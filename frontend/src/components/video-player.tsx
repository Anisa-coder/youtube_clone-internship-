"use client";
/* eslint-disable react-hooks/immutability -- TextTrack and VTTCue positioning are mutable browser media APIs. */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import Hls from "hls.js";
import {
  Captions, FastForward, Gauge, LoaderCircle, Maximize, Minimize, Pause,
  PictureInPicture2, Play, RectangleHorizontal, Rewind, SkipForward,
  Volume1, Volume2, VolumeX,
} from "lucide-react";
import { api, ApiError, mediaUrl, type Usage, type VideoSubtitle } from "@/lib/api";
import { addGuestWatch, guestLimits } from "@/lib/guest-usage";

type PlaybackProgress = {
  positionSeconds: number;
  durationSeconds: number;
  watchedPercent: number;
  completed: boolean;
  lastWatchedAt: string | null;
};

type NextVideo = { id: string; name: string; thumbnailUrl: string };

type VideoPlayerProps = {
  manifestUrl: string;
  subtitle?: VideoSubtitle | null;
  poster: string;
  title: string;
  videoId: string;
  signedIn: boolean;
  previewSeconds: number | null;
  initialUsage: Usage | null;
  initialProgress: PlaybackProgress | null;
  completionPercent: number;
  previewIntervalSeconds: number;
  previewCount: number;
  availableQualities: number[];
  nextVideo: NextVideo | null;
};

const PLAYBACK_RATES = [0.5, 1, 1.25, 1.5, 2];
const AUTOPLAY_SECONDS = 8;
const CAPTION_LINE_WITH_CONTROLS = 82;
const CAPTION_LINE_WITHOUT_CONTROLS = 88;

function formatTime(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const seconds = Math.floor(value % 60).toString().padStart(2, "0");
  return hours ? `${hours}:${minutes.toString().padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

export default function VideoPlayer({
  manifestUrl, subtitle, poster, title, videoId, signedIn,
  initialProgress, completionPercent, previewIntervalSeconds, previewCount,
  availableQualities, nextVideo,
}: VideoPlayerProps) {
  const router = useRouter();
  const shell = useRef<HTMLDivElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const lastAudibleVolume = useRef(1);
  const subtitleTrack = useRef<HTMLTrackElement>(null);
  const hlsPlayer = useRef<Hls | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastProgressSave = useRef(0);
  const lastPlaybackSample = useRef(0);
  const guestSeconds = useRef(0);
  const instanceId = useId();
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [failed, setFailed] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPercent, setBufferedPercent] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [theater, setTheater] = useState(false);
  const [pip, setPip] = useState(false);
  const [pipAvailable, setPipAvailable] = useState(false);
  const [captionsAvailable, setCaptionsAvailable] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [qualityLevels, setQualityLevels] = useState<Array<{ index: number; height: number }>>([]);
  const [selectedQuality, setSelectedQuality] = useState(-1);
  const [activeQuality, setActiveQuality] = useState<number | null>(availableQualities.at(-1) ?? null);
  const [hoverPreview, setHoverPreview] = useState<{ percent: number; time: number; frame: number } | null>(null);
  const [autoplayCountdown, setAutoplayCountdown] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [controlError, setControlError] = useState("");

  const guestProgressKey = `watch-progress:${videoId}`;

  const saveProgress = useCallback((position?: number, total?: number) => {
    const video = player.current;
    const nextPosition = position ?? video?.currentTime ?? 0;
    const nextDuration = total ?? video?.duration ?? 0;
    if (!Number.isFinite(nextDuration) || nextDuration <= 0) return;
    if (signedIn) {
      void api<{ usage: Usage; progress: PlaybackProgress }>(`/api/videos/${videoId}/playback/heartbeat`, {
        method: "POST",
        body: JSON.stringify({ currentTime: nextPosition, duration: nextDuration }),
        keepalive: true,
      }).catch(error => {
        if (error instanceof ApiError && (error.status === 401 || error.code === "WATCH_LIMIT_REACHED")) {
          video?.pause();
          setControlError(error.code === "WATCH_LIMIT_REACHED" ? "Your watch-time allowance is used for today." : "Sign in again to continue saving progress.");
        } else {
          setStatusMessage("Progress will be saved when the connection returns");
        }
      });
    } else {
      localStorage.setItem(guestProgressKey, JSON.stringify({ positionSeconds: nextPosition, durationSeconds: nextDuration, updatedAt: Date.now() }));
    }
    lastProgressSave.current = Date.now();
  }, [guestProgressKey, signedIn, videoId]);

  useEffect(() => {
    if (!theater) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const exitTheater = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTheater(false);
    };
    window.addEventListener("keydown", exitTheater);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", exitTheater);
    };
  }, [theater]);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (!player.current?.paused) hideTimer.current = setTimeout(() => setControlsVisible(false), 2800);
  }, []);

  const seekBy = useCallback((seconds: number) => {
    const video = player.current;
    if (!video) return;
    const videoDuration = Number.isFinite(video.duration) ? video.duration : 0;
    const targetTime = Math.max(0, Math.min(videoDuration, video.currentTime + seconds));
    if (seconds > 0 && videoDuration > 0 && targetTime >= videoDuration) {
      video.currentTime = videoDuration;
      video.pause();
      setCurrentTime(videoDuration);
      saveProgress(videoDuration, videoDuration);
      if (nextVideo) setAutoplayCountdown(AUTOPLAY_SECONDS);
      setStatusMessage("Video ended");
      showControls();
      return;
    }
    video.currentTime = targetTime;
    setCurrentTime(targetTime);
    setStatusMessage(`${seconds > 0 ? "Forward" : "Back"} ${Math.abs(seconds)} seconds`);
    showControls();
  }, [nextVideo, saveProgress, showControls]);

  const togglePlayback = useCallback(async () => {
    const video = player.current;
    if (!video) return;
    try {
      setControlError("");
      if (video.paused) await video.play(); else video.pause();
    } catch {
      setControlError("Playback could not start. Try the play button again.");
    }
  }, []);

  const toggleMute = useCallback(() => {
    const video = player.current;
    if (!video) return;
    if (video.muted || video.volume === 0) {
      if (video.volume === 0) video.volume = lastAudibleVolume.current;
      video.muted = false;
    } else {
      video.muted = true;
    }
    setStatusMessage(video.muted ? "Muted" : "Unmuted");
  }, []);

  const changeVolume = useCallback((delta: number) => {
    const video = player.current;
    if (!video) return;
    video.muted = false;
    video.volume = Math.max(0, Math.min(1, video.volume + delta));
    setStatusMessage(`Volume ${Math.round(video.volume * 100)} percent`);
  }, []);

  const changeSpeed = useCallback((direction: number) => {
    const video = player.current;
    if (!video) return;
    const currentIndex = PLAYBACK_RATES.indexOf(video.playbackRate);
    const nextIndex = Math.max(0, Math.min(PLAYBACK_RATES.length - 1, currentIndex + direction));
    video.playbackRate = PLAYBACK_RATES[nextIndex];
    setStatusMessage(`Speed ${PLAYBACK_RATES[nextIndex]} times`);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (!wrapper.current) return;
    try {
      setControlError("");
      if (!document.fullscreenEnabled) throw new Error("Fullscreen unavailable");
      if (document.fullscreenElement) await document.exitFullscreen(); else await wrapper.current.requestFullscreen();
    } catch {
      setControlError("Full screen is unavailable in this browser window. Try opening the video in a separate browser tab.");
    }
  }, []);

  const togglePip = useCallback(async () => {
    const video = player.current;
    if (!video) return;
    try {
      setControlError("");
      if (!document.pictureInPictureEnabled || video.disablePictureInPicture) throw new Error("PiP unavailable");
      if (video.readyState === 0) {
        setControlError("Wait for the video to load before using Picture-in-Picture.");
        return;
      }
      if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await video.requestPictureInPicture();
    } catch {
      setControlError("Picture-in-Picture is unavailable in this browser window. Try opening the video in a separate browser tab.");
    }
  }, []);

  const toggleCaptions = useCallback(() => {
    const uploadedTrack = subtitleTrack.current;
    if (uploadedTrack) {
      if (uploadedTrack.readyState === HTMLTrackElement.ERROR) return;
      const track = uploadedTrack.track;
      const enable = track.mode !== "showing";
      track.mode = enable ? "showing" : "disabled";
      setCaptionsEnabled(enable);
      setStatusMessage(enable ? "Captions on" : "Captions off");
      return;
    }
    const tracks = player.current?.textTracks;
    const hls = hlsPlayer.current;
    if (!tracks?.length && !hls?.subtitleTracks.length) return;
    const enable = !captionsEnabled;
    if (hls?.subtitleTracks.length) hls.subtitleTrack = enable ? 0 : -1;
    if (tracks) {
      for (let index = 0; index < tracks.length; index += 1) {
        // The media API exposes caption visibility only through this mutable browser property.
        tracks[index].mode = enable && index === 0 ? "showing" : "disabled";
      }
    }
    setCaptionsEnabled(enable);
    setStatusMessage(enable ? "Captions on" : "Captions off");
  }, [captionsEnabled]);

  useEffect(() => {
    const track = subtitleTrack.current?.track;
    if (!track) return;
    const positionCues = () => {
      if (!track.cues) return;
      for (let index = 0; index < track.cues.length; index += 1) {
        const cue = track.cues[index];
        if (cue instanceof VTTCue) {
          cue.snapToLines = false;
          cue.line = controlsVisible ? CAPTION_LINE_WITH_CONTROLS : CAPTION_LINE_WITHOUT_CONTROLS;
          cue.lineAlign = "center";
          cue.position = 50;
          cue.align = "center";
          cue.size = 86;
        }
      }
    };
    track.addEventListener("cuechange", positionCues);
    window.addEventListener("resize", positionCues);
    positionCues();
    return () => { track.removeEventListener("cuechange", positionCues); window.removeEventListener("resize", positionCues); };
  }, [controlsVisible, fullscreen, theater, subtitle]);

  const playNext = useCallback(() => {
    if (nextVideo) router.push(`/watch/${nextVideo.id}`);
  }, [nextVideo, router]);

  useEffect(() => {
    const video = player.current;
    if (!video || !manifestUrl) return;
    const source = mediaUrl(manifestUrl);
    if (video.canPlayType("application/vnd.apple.mpegurl")) video.src = source;
    else if (Hls.isSupported()) {
      const hls = new Hls({ maxBufferLength: 20, maxMaxBufferLength: 30, xhrSetup: xhr => { xhr.withCredentials = true; } });
      hlsPlayer.current = hls;
      hls.loadSource(source);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setQualityLevels(hls.levels.map((level, index) => ({ index, height: level.height })));
        setBuffering(false);
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => setActiveQuality(hls.levels[data.level]?.height ?? null));
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => setCaptionsAvailable(hls.subtitleTracks.length > 0));
      hls.on(Hls.Events.ERROR, (_event, data) => { if (data.fatal) { setFailed(true); setBuffering(false); } });
      return () => { hlsPlayer.current = null; hls.destroy(); };
    } else queueMicrotask(() => { setFailed(true); setBuffering(false); });
  }, [manifestUrl]);

  useEffect(() => {
    const video = player.current;
    if (!video) return;
    const onFullscreen = () => setFullscreen(document.fullscreenElement === wrapper.current);
    const onEnterPip = () => setPip(true);
    const onLeavePip = () => setPip(false);
    document.addEventListener("fullscreenchange", onFullscreen);
    video.addEventListener("enterpictureinpicture", onEnterPip);
    video.addEventListener("leavepictureinpicture", onLeavePip);
    setPipAvailable(Boolean(document.pictureInPictureEnabled && !video.disablePictureInPicture));
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreen);
      video.removeEventListener("enterpictureinpicture", onEnterPip);
      video.removeEventListener("leavepictureinpicture", onLeavePip);
    };
  }, []);

  useEffect(() => {
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("platform-video-playback");
    const pauseForOtherPlayer = (otherId: string) => { if (otherId !== instanceId) player.current?.pause(); };
    if (channel) channel.onmessage = event => pauseForOtherPlayer(event.data?.instanceId);
    const onLocalPlay = (event: Event) => pauseForOtherPlayer((event as CustomEvent<string>).detail);
    window.addEventListener("platform-video-play", onLocalPlay);
    const video = player.current;
    const announce = () => {
      channel?.postMessage({ instanceId });
      window.dispatchEvent(new CustomEvent("platform-video-play", { detail: instanceId }));
    };
    video?.addEventListener("play", announce);
    return () => { video?.removeEventListener("play", announce); window.removeEventListener("platform-video-play", onLocalPlay); channel?.close(); };
  }, [instanceId]);

  useEffect(() => {
    if (autoplayCountdown === null || !nextVideo) return;
    if (autoplayCountdown <= 0) { playNext(); return; }
    const timer = setTimeout(() => setAutoplayCountdown(value => value === null ? null : value - 1), 1000);
    return () => clearTimeout(timer);
  }, [autoplayCountdown, nextVideo, playNext]);

  useEffect(() => {
    const save = () => saveProgress();
    const video = player.current;
    window.addEventListener("pagehide", save);
    video?.addEventListener("pause", save);
    return () => { window.removeEventListener("pagehide", save); video?.removeEventListener("pause", save); if (hideTimer.current) clearTimeout(hideTimer.current); };
  }, [saveProgress]);

  function handleLoadedMetadata(video: HTMLVideoElement) {
    setDuration(video.duration);
    setVolume(video.volume);
    setMuted(video.muted);
    setCaptionsAvailable(video.textTracks.length > 0);
    let resumeAt = initialProgress?.completed ? 0 : initialProgress?.positionSeconds || 0;
    if (!signedIn) {
      try { resumeAt = Number(JSON.parse(localStorage.getItem(guestProgressKey) || "null")?.positionSeconds) || 0; } catch { resumeAt = 0; }
    }
    if (resumeAt > 0 && resumeAt < video.duration - 5) {
      video.currentTime = resumeAt;
      setCurrentTime(resumeAt);
      setStatusMessage(`Resumed at ${formatTime(resumeAt)}`);
    }
  }

  function updateBuffer(video: HTMLVideoElement) {
    if (!video.duration || !video.buffered.length) return setBufferedPercent(0);
    for (let index = 0; index < video.buffered.length; index += 1) {
      if (video.buffered.start(index) <= video.currentTime && video.buffered.end(index) >= video.currentTime) {
        setBufferedPercent(Math.min(100, video.buffered.end(index) / video.duration * 100));
        return;
      }
    }
  }

  function handleTimeUpdate(video: HTMLVideoElement) {
    const value = video.currentTime;
    setCurrentTime(value);
    updateBuffer(video);
    const elapsed = value - lastPlaybackSample.current;
    lastPlaybackSample.current = value;
    if (!signedIn && !video.paused && elapsed > 0 && elapsed < 2) {
      guestSeconds.current += elapsed;
      if (guestSeconds.current >= 10) {
        const next = addGuestWatch(Math.floor(guestSeconds.current));
        guestSeconds.current = 0;
        if (next.watchSeconds >= guestLimits.watchSeconds) video.pause();
      }
    }
    if (Date.now() - lastProgressSave.current >= 10_000) saveProgress(value, video.duration);
  }

  function handleKeyboard(event: React.KeyboardEvent<HTMLDivElement>) {
    const key = event.key.toLowerCase();
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.metaKey) return;
    if (event.ctrlKey && (key !== "m" || event.shiftKey)) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    // Keep typing and native slider/menu keyboard interactions intact.
    if (target?.isContentEditable || target?.closest('textarea, select, [role="textbox"], [role="menu"], [role="dialog"]')) return;
    const input = target?.closest("input");
    if (input && input.type !== "range") return;
    if (input && [" ", "arrowleft", "arrowright", "arrowup", "arrowdown"].includes(key)) return;
    if (key === " " && target?.closest("button, a, [role='button']")) return;
    if (![" ", "k", "arrowleft", "arrowright", "arrowup", "arrowdown", "m", "f", "t", "p", "c", "n", ">", ".", "<", ","].includes(key)) return;
    event.preventDefault();
    if (event.repeat && [" ", "k", "m", "f", "t", "p", "c", "n"].includes(key)) return;
    showControls();
    if (key === " " || key === "k") void togglePlayback();
    else if (key === "arrowleft") seekBy(event.shiftKey ? -30 : -10);
    else if (key === "arrowright") seekBy(event.shiftKey ? 30 : 10);
    else if (key === "arrowup") changeVolume(0.1);
    else if (key === "arrowdown") changeVolume(-0.1);
    else if (key === "m") toggleMute();
    else if (key === "f") void toggleFullscreen();
    else if (key === "t") setTheater(value => !value);
    else if (key === "p") void togglePip();
    else if (key === "c") toggleCaptions();
    else if (key === "n") playNext();
    else if (key === ">" || key === ".") changeSpeed(1);
    else if (key === "<" || key === ",") changeSpeed(-1);
  }

  function updateHoverPreview(event: React.PointerEvent<HTMLDivElement>) {
    if (!duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const percent = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const previewTime = percent * duration;
    const frame = Math.max(0, Math.min(Math.max(0, previewCount - 1), Math.floor(previewTime / Math.max(1, previewIntervalSeconds))));
    setHoverPreview({ percent, time: previewTime, frame });
  }

  const qualityLabel = selectedQuality === -1 ? `Auto${activeQuality ? ` · ${activeQuality}p` : ""}` : `${qualityLevels.find(level => level.index === selectedQuality)?.height || activeQuality || ""}p`;
  const remaining = Math.max(0, duration - currentTime);
  const progressPercent = duration ? Math.min(100, currentTime / duration * 100) : 0;

  return <div ref={shell} className={`video-player-shell${theater ? " is-theater" : ""}`}>
    <div
      ref={wrapper}
      className={`custom-player${controlsVisible ? " controls-visible" : " controls-hidden"}`}
      tabIndex={0}
      aria-label={`${title} video player`}
      onKeyDown={handleKeyboard}
      onPointerMove={showControls}
      onFocus={showControls}
      onPointerDown={event => {
        if (!(event.target instanceof Element && event.target.closest("button, input, select, a"))) wrapper.current?.focus({ preventScroll: true });
        showControls();
      }}
      onPointerLeave={() => { if (playing) setControlsVisible(false); }}
    >
      <video
        ref={player}
        className="watch-player"
        crossOrigin="use-credentials"
        playsInline
        preload="metadata"
        poster={poster}
        aria-label={title}
        onClick={() => void togglePlayback()}
        onDoubleClick={() => void toggleFullscreen()}
        onPlay={() => { setPlaying(true); setAutoplayCountdown(null); showControls(); }}
        onPause={() => { setPlaying(false); setControlsVisible(true); }}
        onEnded={event => { saveProgress(event.currentTarget.duration, event.currentTarget.duration); if (nextVideo) setAutoplayCountdown(AUTOPLAY_SECONDS); }}
        onTimeUpdate={event => handleTimeUpdate(event.currentTarget)}
        onDurationChange={event => setDuration(event.currentTarget.duration)}
        onLoadedMetadata={event => handleLoadedMetadata(event.currentTarget)}
        onVolumeChange={event => {
          const video = event.currentTarget;
          if (video.volume > 0) lastAudibleVolume.current = video.volume;
          setVolume(video.volume);
          setMuted(video.muted);
        }}
        onRateChange={event => setPlaybackRate(event.currentTarget.playbackRate)}
        onProgress={event => updateBuffer(event.currentTarget)}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => setBuffering(false)}
        onCanPlay={() => setBuffering(false)}
        onError={() => { setFailed(true); setBuffering(false); }}
      >
        {subtitle && <track
          ref={subtitleTrack}
          kind="subtitles"
          src={mediaUrl(subtitle.url)}
          srcLang={subtitle.language}
          label={new Intl.DisplayNames(["en"], { type: "language" }).of(subtitle.language)}
          onError={() => {
            setCaptionsEnabled(false);
            setControlError("Subtitles could not be loaded.");
          }}
        />}
        Your browser does not support video playback.
      </video>

      <div className="player-topbar" aria-hidden={!controlsVisible}>
        <span className="player-quality-badge">{qualityLabel}</span>
        <span>{Math.round(progressPercent)}% watched{progressPercent >= completionPercent ? " · Complete" : ""}</span>
      </div>

      {buffering && <div className="player-loading" role="status"><LoaderCircle aria-hidden="true" /><span>Loading video</span></div>}
      {!playing && !buffering && !failed && <button className="player-center-play" type="button" aria-label="Play video" onClick={() => void togglePlayback()}><Play fill="currentColor" aria-hidden="true" /></button>}

      {autoplayCountdown !== null && nextVideo && <div className="player-autoplay" role="dialog" aria-label="Up next">
        <Image src={mediaUrl(nextVideo.thumbnailUrl)} alt="" width={150} height={84} unoptimized />
        <div><span>Up next in {autoplayCountdown}</span><strong>{nextVideo.name}</strong><button type="button" onClick={() => setAutoplayCountdown(null)}>Cancel autoplay</button></div>
      </div>}

      <div className="player-controls" aria-hidden={!controlsVisible}>
        <div className="player-timeline" onPointerMove={updateHoverPreview} onPointerLeave={() => setHoverPreview(null)}>
          <span className="player-buffered" style={{ width: `${bufferedPercent}%` }} />
          <span className="player-played" style={{ width: `${progressPercent}%` }} />
          {hoverPreview && <div className="player-preview" style={{ left: `${hoverPreview.percent * 100}%` }}>
            <Image src={mediaUrl(`/api/videos/${videoId}/previews/${String(hoverPreview.frame).padStart(5, "0")}.jpg`)} alt="" width={176} height={99} unoptimized />
            <span>{formatTime(hoverPreview.time)}</span>
          </div>}
          <input className="player-seek" type="range" min={0} max={duration || 0} step="0.1" value={Math.min(currentTime, duration || 0)}
            aria-label="Video position" aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
            onChange={event => { if (player.current) { player.current.currentTime = Number(event.target.value); setCurrentTime(Number(event.target.value)); } }} />
        </div>

        <div className="player-control-row">
          <button type="button" aria-label={playing ? "Pause (Space)" : "Play (Space)"} onClick={() => void togglePlayback()}>{playing ? <Pause /> : <Play fill="currentColor" />}</button>
          <button type="button" aria-label="Back 10 seconds (Left arrow)" onClick={() => seekBy(-10)}><Rewind /></button>
          <button type="button" aria-label="Forward 10 seconds (Right arrow)" onClick={() => seekBy(10)}><FastForward /></button>
          <div className="player-volume-group">
            <button type="button" aria-label={muted || volume === 0 ? "Unmute (M)" : "Mute (M)"} aria-keyshortcuts="M" onClick={toggleMute}>
              {muted || volume === 0 ? <VolumeX /> : volume < 0.5 ? <Volume1 /> : <Volume2 />}
            </button>
            <input className="player-volume" type="range" min={0} max={1} step="0.05" value={muted ? 0 : volume} aria-label="Volume"
              aria-valuetext={`${Math.round((muted ? 0 : volume) * 100)} percent`}
              onChange={event => { if (player.current) { player.current.muted = false; player.current.volume = Number(event.target.value); } }} />
          </div>
          <span className="player-time"><span>{formatTime(currentTime)}</span><span className="player-time-divider">/</span><span>{formatTime(duration)}</span><span className="player-remaining">−{formatTime(remaining)}</span></span>

          <div className="player-control-spacer" />
          <label className="player-select-control" title="Playback speed">
            <Gauge aria-hidden="true" />
            <select aria-label="Playback speed" value={playbackRate} onChange={event => { if (player.current) player.current.playbackRate = Number(event.target.value); }}>
              {PLAYBACK_RATES.map(rate => <option key={rate} value={rate}>{rate}×</option>)}
            </select>
          </label>
          {qualityLevels.length > 1 && <select className="player-quality" aria-label="Playback quality" value={selectedQuality} onChange={event => {
            const value = Number(event.target.value); setSelectedQuality(value); if (hlsPlayer.current) hlsPlayer.current.currentLevel = value;
          }}><option value={-1}>Auto</option>{qualityLevels.map(level => <option key={level.index} value={level.index}>{level.height}p</option>)}</select>}
          <button type="button" aria-label={`${captionsEnabled ? "Disable" : "Enable"} captions (C)`} aria-pressed={captionsEnabled} disabled={!subtitle && !captionsAvailable} onClick={toggleCaptions}><Captions /></button>
          <button type="button" aria-label={`${pip ? "Exit" : "Enter"} Picture-in-Picture (P)`} aria-pressed={pip} disabled={!pipAvailable} onClick={() => void togglePip()}><PictureInPicture2 /></button>
          <button type="button" aria-label={`${theater ? "Exit" : "Enter"} theater mode (T)`} aria-pressed={theater} onClick={() => setTheater(value => !value)}><RectangleHorizontal /></button>
          {nextVideo && <button type="button" aria-label="Play next video (N)" onClick={playNext}><SkipForward /></button>}
          <button type="button" aria-label={fullscreen ? "Exit fullscreen (F)" : "Enter fullscreen (F)"} onClick={() => void toggleFullscreen()}>{fullscreen ? <Minimize /> : <Maximize />}</button>
        </div>
      </div>
      <span className="sr-only" aria-live="polite">{statusMessage}</span>
    </div>

    {failed && <p className="player-note" role="alert">This browser could not start protected playback.</p>}
    {controlError && <p className="player-note" role="alert">{controlError}</p>}
  </div>;
}
