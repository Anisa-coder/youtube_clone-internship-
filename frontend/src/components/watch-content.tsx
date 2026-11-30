"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Download, LoaderCircle, ThumbsDown, ThumbsUp } from "lucide-react";
import Comments from "@/components/comments";
import VideoPlayer from "@/components/video-player";
import ChannelAvatar from "@/components/channel-avatar";
import RelativeTime from "@/components/relative-time";
import PreRollAd from "@/components/pre-roll-ad";
import { useAuth } from "@/components/auth-context";
import { api, mediaUrl, type AdvertisementPlayback, type Course, type Page, type Usage, type Video, type VideoDetails, type VideoSubtitle } from "@/lib/api";
import { notifyError } from "@/lib/notify";
import { canGuestDownload, getGuestUsage, guestLimits, recordGuestDownload, reserveGuestPreview } from "@/lib/guest-usage";

type PlaybackProgress = { positionSeconds: number; durationSeconds: number; watchedPercent: number; completed: boolean; lastWatchedAt: string | null };
type Playback = { manifestUrl: string; subtitle?: VideoSubtitle | null; previewSeconds: number | null; maxQuality: number; availableQualities: number[]; progress: PlaybackProgress | null; completionPercent: number; advertisement?: AdvertisementPlayback | null };

function AdminReleaseSchedule({ video, onSaved }: { video: VideoDetails; onSaved: (video: VideoDetails) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const local = (value: string | null) => value ? new Date(new Date(value).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); const fields = new FormData(event.currentTarget);
    const date = (name: string) => { const raw = String(fields.get(name) || ""); return raw ? new Date(raw).toISOString() : null; };
    try { const result = await api<{ video: Video }>(`/api/admin/videos/${video.id}/release`, { method: "PATCH", body: JSON.stringify({ paidReleaseAt: date("paidReleaseAt"), publicReleaseAt: date("publicReleaseAt") }) }); onSaved({ ...video, ...result.video }); }
    catch (cause) { setError(notifyError(cause, "Could not save release schedule.")); } finally { setBusy(false); }
  }
  return <details className="admin-release"><summary>Admin release schedule</summary><form onSubmit={save}><fieldset disabled={busy}><label>Paid release<input name="paidReleaseAt" type="datetime-local" defaultValue={local(video.paidReleaseAt)} /></label><label>Public release<input name="publicReleaseAt" type="datetime-local" defaultValue={local(video.publicReleaseAt)} /></label><button>Save</button>{error && <p role="alert">{error}</p>}</fieldset></form></details>;
}

export default function WatchContent({ videoId }: { videoId: string }) {
  const { user, loading: authLoading, signIn } = useAuth();
  const [video, setVideo] = useState<VideoDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [playback, setPlayback] = useState<Playback | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [nextVideo, setNextVideo] = useState<Video | null>(null);
  const playbackReady = video?.processingStatus === "ready";
  const playbackAccess = video?.accessLevel;
  const playbackUserKey = user ? `${user.id}:${user.subscription.tier || "free"}:${user.subscription.status}` : "guest";

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    api<{ video: VideoDetails }>(`/api/videos/${videoId}`)
      .then(({ video }) => { if (active) { setVideo(video); setError(""); } })
      .catch(cause => { if (active) setError(notifyError(cause, "Could not load video.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [videoId, authLoading]);

  useEffect(() => {
    if (!video || video.processingStatus === "ready" || video.processingStatus === "failed") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const refreshVideo = async () => {
      try {
        const result = await api<{ video: VideoDetails }>(`/api/videos/${videoId}`);
        if (!active) return;
        setVideo(result.video);
        if (result.video.processingStatus !== "ready" && result.video.processingStatus !== "failed") {
          timer = setTimeout(refreshVideo, 1500);
        }
      } catch (cause) {
        if (!active) return;
        setError(notifyError(cause, "Could not check video preparation."));
        timer = setTimeout(refreshVideo, 3000);
      }
    };

    timer = setTimeout(refreshVideo, 1000);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [video, videoId]);

  useEffect(() => {
    let active = true;
    const courseId = new URLSearchParams(window.location.search).get("course");
    if (courseId) {
      api<{ course: Course }>(`/api/courses/${courseId}`).then(({ course }) => {
        if (!active) return;
        const index = course.lessons.findIndex(lesson => lesson.video.id === videoId);
        const lesson = index >= 0 ? course.lessons[index + 1] : undefined;
        setNextVideo(lesson ? { ...lesson.video, id: `${lesson.video.id}?course=${courseId}` } : null);
      }).catch(() => { if (active) setNextVideo(null); });
      return () => { active = false; };
    }
    api<Page<Video>>("/api/videos?page=1&limit=20")
      .then(result => {
        if (!active) return;
        const currentIndex = result.items.findIndex(item => item.id === videoId);
        const candidate = currentIndex >= 0 ? result.items[currentIndex + 1] : result.items.find(item => item.id !== videoId);
        setNextVideo(candidate || result.items.find(item => item.id !== videoId) || null);
      })
      .catch(() => { if (active) setNextVideo(null); });
    return () => { active = false; };
  }, [videoId]);

  useEffect(() => {
    if (!playbackReady || authLoading) return;
    if (playbackUserKey === "guest") {
      const guest = getGuestUsage();
      if (guest.watchSeconds >= guestLimits.watchSeconds) { queueMicrotask(() => setError("Your Free watch-time allowance is used for today.")); return; }
      if (playbackAccess === "premium" && !reserveGuestPreview(videoId)) { queueMicrotask(() => setError("Your three Free premium previews are used for today.")); return; }
    }
    let active = true;
    const storageKey = `playback-ad-session:${videoId}`;
    let adSessionId = localStorage.getItem(storageKey);
    if (!adSessionId) { adSessionId = crypto.randomUUID(); localStorage.setItem(storageKey, adSessionId); }
    api<{ playback: Playback; usage: Usage | null }>(`/api/videos/${videoId}/playback`, { method: "POST", body: JSON.stringify({ adSessionId }) })
      .then(result => { if (active) { setPlayback(result.playback); setUsage(result.usage); } })
      .catch(cause => { if (active) setError(notifyError(cause, "Could not start playback.")); });
    return () => { active = false; };
  }, [videoId, playbackReady, playbackAccess, playbackUserKey, authLoading]);

  async function react(type: "like" | "dislike") {
    if (!user) { signIn(); return; }
    if (!video) return;
    setBusy(true);
    setError("");
    try {
      const previous = video.myReaction;
      const next = previous === type ? null : type;
      await api(`/api/videos/${videoId}/reaction`, next ? { method: "PUT", body: JSON.stringify({ type: next }) } : { method: "DELETE" });
      setVideo({ ...video, myReaction: next,
        likes: video.likes + (next === "like" ? 1 : 0) - (previous === "like" ? 1 : 0),
        dislikes: video.dislikes + (next === "dislike" ? 1 : 0) - (previous === "dislike" ? 1 : 0),
      });
    } catch (cause) { setError(notifyError(cause, "Could not save reaction.")); }
    finally { setBusy(false); }
  }

  async function toggleSaved() {
    if (!user) { signIn(); return; }
    if (!video) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/me/watch-later/${videoId}`, { method: video.saved ? "DELETE" : "PUT" });
      setVideo({ ...video, saved: !video.saved });
    } catch (cause) { setError(notifyError(cause, "Could not update watch later.")); }
    finally { setBusy(false); }
  }

  async function toggleAccess() {
    if (!video || !user?.isAdmin) return;
    setBusy(true); setError("");
    try {
      const accessLevel = video.accessLevel === "premium" ? "public" : "premium";
      const result = await api<{ video: VideoDetails }>(`/api/admin/videos/${videoId}/access`, { method: "PATCH", body: JSON.stringify({ accessLevel }) });
      setPlayback(null); setVideo({ ...video, accessLevel: result.video.accessLevel });
    } catch (cause) { setError(notifyError(cause, "Could not change video access.")); }
    finally { setBusy(false); }
  }

  async function reprocessVideo() {
    if (!video || !user?.isAdmin) return;
    setBusy(true); setError("");
    try {
      const result = await api<{ video: VideoDetails }>(`/api/admin/videos/${videoId}/reprocess`, { method: "POST", body: JSON.stringify({}) });
      setPlayback(null);
      setVideo({ ...video, processingStatus: result.video.processingStatus });
    } catch (cause) { setError(notifyError(cause, "Could not queue video processing.")); }
    finally { setBusy(false); }
  }

  async function downloadVideo() {
    setBusy(true);
    setError("");
    try {
      if (!user) {
        if (video?.accessLevel === "premium") throw new Error("A paid subscription is required to download premium videos.");
        if (!canGuestDownload(videoId)) throw new Error("Your Free download allowance is used for today.");
        const result = await api<{ fileUrl: string }>(`/api/videos/${videoId}/guest-download`, { method: "POST", body: JSON.stringify({}) });
        const link = document.createElement("a"); link.href = mediaUrl(result.fileUrl); link.style.display = "none";
        document.body.appendChild(link); link.click(); link.remove(); recordGuestDownload(videoId); return;
      }
      const result = await api<{ download: { fileUrl: string } }>(`/api/videos/${videoId}/downloads`, { method: "POST", body: JSON.stringify({}) });
      const link = document.createElement("a");
      link.href = mediaUrl(result.download.fileUrl);
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (cause) { setError(notifyError(cause, "Could not start download.")); }
    finally { setBusy(false); }
  }

  if (loading || authLoading) return <p className="state-message">Loading video…</p>;
  if (!video) return <p className="state-message" role="alert">{error || "Video not found."}</p>;
  return <div className="watch-container">
    <Link href="/" className="back-link">← Back to Home</Link>
    {playback?.advertisement ? <PreRollAd advertisement={playback.advertisement} poster={mediaUrl(video.thumbnailUrl)} onComplete={() => setPlayback(current => current ? { ...current, advertisement: null } : current)} /> : playback ? <VideoPlayer
      manifestUrl={playback.manifestUrl}
      subtitle={playback.subtitle}
      poster={mediaUrl(video.thumbnailUrl)}
      title={video.name}
      videoId={video.id}
      signedIn={Boolean(user)}
      previewSeconds={playback.previewSeconds}
      initialUsage={usage}
      initialProgress={playback.progress}
      completionPercent={playback.completionPercent}
      previewIntervalSeconds={video.previewIntervalSeconds}
      previewCount={video.previewCount}
      availableQualities={playback.availableQualities}
      nextVideo={nextVideo ? { id: nextVideo.id, name: nextVideo.name, thumbnailUrl: nextVideo.thumbnailUrl } : null}
    /> : <div className={`video-processing-state${video.processingStatus === "failed" ? " is-failed" : ""}`} role="status" aria-live="polite" aria-busy={video.processingStatus !== "failed"}>
      {video.processingStatus !== "failed" && <LoaderCircle className="processing-spinner" aria-hidden="true" />}
      <strong>{video.processingStatus === "failed" ? "This video could not be processed." : "Preparing your video"}</strong>
      {video.processingStatus !== "failed" && <span>Playback will start as soon as processing is complete.</span>}
    </div>}
    <h1 className="watch-title">{video.name}</h1>
    <div className="watch-channel">
      <ChannelAvatar name={video.channel.name} picture={video.channel.picture} />
      <div><h2>{video.channel.name}</h2><p>@{video.channel.handle}</p></div>
    </div>
    <div className="video-actions">
      <button type="button" disabled={busy} aria-pressed={video.myReaction === "like"} onClick={() => void react("like")}><ThumbsUp size={18} fill={video.myReaction === "like" ? "currentColor" : "none"} aria-hidden="true" />Like · {video.likes}</button>
      <button type="button" disabled={busy} aria-pressed={video.myReaction === "dislike"} onClick={() => void react("dislike")}><ThumbsDown size={18} fill={video.myReaction === "dislike" ? "currentColor" : "none"} aria-hidden="true" />Dislike · {video.dislikes}</button>
      <button type="button" disabled={busy} aria-pressed={video.saved} onClick={() => void toggleSaved()}>{video.saved ? "Saved to watch later" : "Watch later"}</button>
      <button type="button" disabled={busy || video.processingStatus !== "ready"} onClick={() => void downloadVideo()}><Download size={18} aria-hidden="true" />Download</button>
      {user?.isAdmin && <button type="button" disabled={busy} onClick={() => void toggleAccess()}>{video.accessLevel === "premium" ? "Make public" : "Make premium"}</button>}
      {user?.isAdmin && video.processingStatus === "failed" && <button type="button" disabled={busy} onClick={() => void reprocessVideo()}>Retry processing</button>}
    </div>
    {user?.isAdmin && <AdminReleaseSchedule video={video} onSaved={updated => { setPlayback(null); setVideo(updated); }} />}
    {error && <p className="account-form-message is-error" role="alert">{error}</p>}
    <div className="video-description"><p><strong><RelativeTime value={video.createdAt} /></strong></p><p>{video.description || "No description."}</p></div>
    <Comments videoId={videoId} />
  </div>;
}
