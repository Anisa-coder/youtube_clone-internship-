"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, CameraOff, Copy, Hand, Mic, MicOff, MonitorUp, PhoneOff, Users } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { API_BASE } from "@/lib/api";
import { MeetingCall, type CallView, type MeetingMessage, type Participant } from "@/lib/meeting-call";
import { recordMeeting } from "@/lib/meeting-recording";
import styles from "./meetings.module.css";

const roomIdPattern = /^[a-f0-9]{24}$/;
const emojis = ["👍", "👏", "❤️", "😂", "🎉"];

function signInForMeeting(roomId?: string) {
  // OAuth must navigate to the backend to begin the existing sign-in flow.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`${API_BASE}/auth/google?meeting=${encodeURIComponent(roomId || "lobby")}`);
}

function messageFor(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function Tile({ person, stream, local, speaking, quality, onBlocked }: {
  person: Participant; stream?: MediaStream; local: boolean; speaking: boolean; quality?: string; onBlocked: () => void;
}) {
  const element = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = element.current;
    if (!video) return;
    video.srcObject = stream || null;
    if (stream) void video.play().catch(() => { if (!local) onBlocked(); });
    return () => { video.srcObject = null; };
  }, [stream, local, onBlocked]);

  const videoVisible = person.camera || person.sharing;
  return <article className={`${styles.tile} ${speaking ? styles.speaking : ""}`}>
    <video ref={element} autoPlay playsInline muted={local || !person.mic}
      className={videoVisible ? styles.tileVideo : styles.tileAudio}
      data-recording-name={person.name} data-recording-video={videoVisible} data-recording-mic={person.mic}
      aria-label={`Video from ${person.name}`} />
    {!videoVisible && <span className={styles.avatar} aria-hidden="true">{person.name.slice(0, 1).toUpperCase()}</span>}
    <div className={styles.tileLabel}>
      <strong>{person.name}{local ? " (you)" : ""}</strong>
      <span>{speaking ? "Speaking · " : ""}{person.sharing ? "Sharing screen · " : ""}{person.mic ? "Mic on" : "Muted"} · {person.camera ? "Camera on" : "Camera off"}</span>
      {quality && <span>Connection {quality.toLowerCase()}</span>}
    </div>
    {person.hand && <span className={styles.raised}><Hand size={15} aria-hidden="true" /> Hand raised</span>}
  </article>;
}

function MeetingRoom({ id }: { id: string }) {
  const { user, loading } = useAuth();
  const userId = user?.id;
  const call = useRef<MeetingCall | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const recorder = useRef<ReturnType<typeof recordMeeting> | null>(null);
  const [view, setView] = useState<CallView | null>(null);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [messages, setMessages] = useState<MeetingMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [panel, setPanel] = useState<"people" | "chat">("people");
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [now, setNow] = useState(0);
  const [recording, setRecording] = useState(false);
  const [startingRecording, setStartingRecording] = useState(false);
  const [savedRecording, setSavedRecording] = useState<Blob | null>(null);
  const marker = `meeting-joined:${id}:${userId}`;

  const begin = useCallback(() => {
    if (call.current || !userId || !roomIdPattern.test(id)) return;
    if (typeof RTCPeerConnection === "undefined" || !window.isSecureContext) {
      setError("Meetings require a WebRTC browser on HTTPS or localhost.");
      return;
    }
    setError("");
    setNotice("");
    setJoining(true);
    setMessages([]);
    call.current = new MeetingCall(id, {
      view: next => {
        setView(next);
        if (next.status === "joined") {
          sessionStorage.setItem(marker, "1");
          setJoining(false);
        }
        if (next.status === "reconnecting") recorder.current?.stop();
      },
      chat: incoming => setMessages(previous => [...new Map([...previous, ...incoming].map(item => [item.id, item])).values()].slice(-50)),
      error: setError,
      ended: message => {
        recorder.current?.stop();
        sessionStorage.removeItem(marker);
        call.current = null;
        setJoining(false);
        setView(null);
        setNotice(message);
      },
    });
    void call.current.resumeAudio();
  }, [id, marker, userId]);

  useEffect(() => {
    let active = true;
    const requested = `meeting-requested:${id}`;
    if (userId && (sessionStorage.getItem(marker) || sessionStorage.getItem(requested))) {
      queueMicrotask(() => {
        if (!active) return;
        sessionStorage.removeItem(requested);
        begin();
      });
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(timer);
      recorder.current?.stop(true);
      call.current?.close();
      call.current = null;
    };
  }, [begin, id, marker, userId]);

  const refreshDevices = useCallback(async () => {
    const list = await navigator.mediaDevices?.enumerateDevices?.().catch(() => []);
    if (list) setDevices(list.filter(device => device.deviceId));
  }, []);
  useEffect(() => {
    if (view?.status !== "joined") return;
    const media = navigator.mediaDevices;
    void refreshDevices();
    media?.addEventListener("devicechange", refreshDevices);
    return () => media?.removeEventListener("devicechange", refreshDevices);
  }, [view?.status, refreshDevices]);

  const onBlocked = useCallback(() => setAudioBlocked(true), []);
  const active = view?.status === "joined";
  const room = view?.room;
  const self = room?.participants.find(person => person.id === view?.selfId);
  const elapsed = room ? Math.max(0, Math.floor((now - room.startedAt) / 1000)) : 0;
  const duration = [Math.floor(elapsed / 3600), Math.floor((elapsed % 3600) / 60), elapsed % 60].map(value => String(value).padStart(2, "0")).join(":");

  async function perform(work: (current: MeetingCall) => unknown | Promise<unknown>) {
    const current = call.current;
    if (!current) return;
    setError("");
    try {
      await work(current);
    } catch (cause) {
      if (call.current === current) setError(messageFor(cause, "Meeting action failed."));
    }
  }

  function leave() {
    recorder.current?.stop();
    sessionStorage.removeItem(marker);
    call.current?.close();
    call.current = null;
    setJoining(false);
    setView(null);
    setNotice("You left the meeting.");
  }

  function action(action: string, to?: string, value?: boolean) {
    return perform(current => current.send("host:action", { action, to, value }));
  }

  async function startRecording() {
    const grid = stage.current;
    const current = call.current;
    if (!grid || !current || recorder.current || startingRecording) return;
    setError("");
    setStartingRecording(true);
    try {
      await current.send("host:action", { action: "recording", value: true });
      if (call.current !== current) return;
      const local = recordMeeting(grid, blob => {
        recorder.current = null;
        setRecording(false);
        if (blob) setSavedRecording(blob);
        else setError("The browser did not produce a recording.");
        if (call.current === current) void current.send("host:action", { action: "recording", value: false }).catch(() => {});
      });
      recorder.current = local;
      setRecording(true);
    } catch (cause) {
      if (call.current === current) {
        void current.send("host:action", { action: "recording", value: false }).catch(() => {});
        setError(messageFor(cause, "Could not start recording."));
      }
    } finally {
      setStartingRecording(false);
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(new URL(`/meetings/${id}`, window.location.origin).href);
      setNotice("Meeting link copied.");
    } catch {
      setNotice("Copy the meeting ID shown on this page.");
    }
  }

  if (!roomIdPattern.test(id)) return <main className={`content ${styles.page}`}><p role="alert">This meeting ID is invalid.</p><Link href="/">Back to home</Link></main>;
  return <main className={`content ${styles.page}`}>
    <header className={styles.header}>
      <div><Link href="/">Home</Link><h1>Meeting room</h1><p className={styles.roomId}>Room ID <code>{id}</code></p></div>
      <button type="button" onClick={() => void copyInvite()}><Copy size={16} aria-hidden="true" /> Copy invite link</button>
    </header>
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    {error && <p role="alert" className={styles.notice}>{error}</p>}
    {savedRecording && <button type="button" onClick={() => saveFile(savedRecording, `meeting-${id}.${savedRecording.type.includes("mp4") ? "mp4" : "webm"}`)}>Download local recording</button>}
    {!room && !joining && !view && <section className={styles.lobby}>
      <h2>Ready to join?</h2>
      <p>Your microphone and camera start off.</p>
      {loading ? <p role="status">Checking your sign-in…</p> : user
        ? <button type="button" className={styles.primary} onClick={begin}>Join meeting</button>
        : <button type="button" className={styles.primary} onClick={() => signInForMeeting(id)}>Sign in to join</button>}
    </section>}
    {(joining || view?.status === "reconnecting") && <div className={styles.actions}>
      <p role="status">{view?.status === "reconnecting" ? "Reconnecting to the meeting…" : "Connecting to the meeting…"}</p>
      <button type="button" onClick={leave}>Cancel</button>
    </div>}
    {room && view && <div className={styles.workspace}>
      <section className={styles.stage} aria-label="Meeting video">
        <div className={styles.session}>
          <span><Users size={16} aria-hidden="true" /> {room.participants.length}/{room.capacity}</span>
          <time>{duration}</time>
          {room.locked && <span>Locked</span>}
          {room.recording && <span className={styles.recording} role="status">● Recording</span>}
        </div>
        <div className={styles.grid} ref={stage}>
          {room.participants.map(person => <Tile key={person.id} person={person}
            stream={person.id === view.selfId ? view.local : view.streams.get(person.id)} local={person.id === view.selfId}
            speaking={view.speaker === person.id} quality={view.qualities.get(person.id)} onBlocked={onBlocked} />)}
        </div>
        {audioBlocked && <button type="button" onClick={() => void perform(async current => {
          await current.resumeAudio();
          const players = Array.from(stage.current?.querySelectorAll("video") || []);
          await Promise.all(players.filter(video => video.srcObject).map(video => video.play()));
          setAudioBlocked(false);
        })}>Enable meeting audio</button>}
        <div className={styles.controls} aria-label="Call controls">
          <button type="button" disabled={!active} aria-pressed={!!self?.mic} onClick={() => void perform(async current => { await current.resumeAudio(); await current.microphone(); await refreshDevices(); })}>
            {self?.mic ? <Mic size={18} aria-hidden="true" /> : <MicOff size={18} aria-hidden="true" />} {self?.mic ? "Mute" : "Unmute"}
          </button>
          <button type="button" disabled={!active} aria-pressed={!!self?.camera} onClick={() => void perform(async current => { await current.video(); await refreshDevices(); })}>
            {self?.camera ? <Camera size={18} aria-hidden="true" /> : <CameraOff size={18} aria-hidden="true" />} {self?.camera ? "Camera off" : "Camera on"}
          </button>
          <button type="button" disabled={!active || !self?.canShare} aria-pressed={!!self?.sharing} onClick={() => void perform(current => current.share())}>
            <MonitorUp size={18} aria-hidden="true" /> {self?.sharing ? "Stop sharing" : "Share screen"}
          </button>
          <button type="button" disabled={!active} aria-pressed={!!self?.hand} onClick={() => void perform(current => current.send("participant:hand", { raised: !self?.hand }))}>
            <Hand size={18} aria-hidden="true" /> {self?.hand ? "Lower hand" : "Raise hand"}
          </button>
          <button type="button" className={styles.danger} onClick={leave}><PhoneOff size={18} aria-hidden="true" /> Leave</button>
        </div>
        <details className={styles.devices}>
          <summary>Audio and camera devices</summary>
          <label>Microphone<select defaultValue="" disabled={!active} onChange={event => { const device = event.target.value; if (device) void perform(current => current.microphone(device)); }}>
            <option value="" disabled>Choose a microphone</option>
            {devices.filter(device => device.kind === "audioinput").map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}
          </select></label>
          <label>Camera<select defaultValue="" disabled={!active} onChange={event => { const device = event.target.value; if (device) void perform(current => current.video({ deviceId: device })); }}>
            <option value="" disabled>Choose a camera</option>
            {devices.filter(device => device.kind === "videoinput").map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}
          </select></label>
          <button type="button" disabled={!active || !self?.camera} onClick={() => void perform(current => current.switchCamera())}>Switch front/rear camera</button>
        </details>
        {self && self.role !== "participant" && <div className={styles.actions}>
          <button type="button" disabled={!active} onClick={() => void action("lock", undefined, !room.locked)}>{room.locked ? "Unlock meeting" : "Lock meeting"}</button>
          {self.role === "host" && <>
            <button type="button" disabled={!active || startingRecording} onClick={() => recording ? recorder.current?.stop() : void startRecording()}>
              {startingRecording ? "Starting recording…" : recording ? "Stop recording" : "Record locally"}
            </button>
            <button type="button" className={styles.danger} disabled={!active} onClick={() => {
              if (window.confirm("End the meeting for everyone?")) void action("end");
            }}>End for everyone</button>
          </>}
        </div>}
      </section>
      <aside className={styles.panel} aria-label="Meeting sidebar">
        <div className={styles.actions}>
          <button type="button" aria-pressed={panel === "people"} onClick={() => setPanel("people")}>Participants</button>
          <button type="button" aria-pressed={panel === "chat"} onClick={() => setPanel("chat")}>Chat</button>
        </div>
        {panel === "people" ? <ul className={styles.people}>
          {room.participants.map(person => <li key={person.id}>
            <strong>{person.name}{person.id === self?.id ? " (you)" : ""}</strong>
            <span>{person.role === "cohost" ? "Co-host" : person.role === "host" ? "Host" : "Participant"}{person.hand ? " · Hand raised" : ""}</span>
            {self && person.id !== self.id && person.role !== "host" &&
              (self.role === "host" || (self.role === "cohost" && person.role === "participant")) &&
              <details>
                <summary>Manage {person.name}</summary>
                <div className={styles.actions}>
                  <button type="button" disabled={!active || !person.mic} onClick={() => void action("mute", person.id)}>Mute mic</button>
                  <button type="button" disabled={!active} onClick={() => void action("share", person.id, !person.canShare)}>{person.canShare ? "Disable sharing" : "Allow sharing"}</button>
                  <button type="button" disabled={!active} onClick={() => void action("chat", person.id, !person.canChat)}>{person.canChat ? "Disable chat" : "Allow chat"}</button>
                  {self.role === "host" && <button type="button" disabled={!active} onClick={() => void action("cohost", person.id, person.role !== "cohost")}>{person.role === "cohost" ? "Remove co-host role" : "Make co-host"}</button>}
                  <button type="button" className={styles.danger} disabled={!active} onClick={() => {
                    if (window.confirm(`Remove ${person.name} from the meeting?`)) void action("kick", person.id);
                  }}>Remove</button>
                </div>
              </details>}
          </li>)}
        </ul> : <>
          <div className={styles.messages} role="log" aria-label="Meeting chat">
            {!messages.length && <p>No messages yet.</p>}
            {messages.map(message => <div key={message.id}>
              <strong>{message.name}</strong> <time>{new Date(message.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
              {message.text && <p>{message.text}</p>}
              {message.file && <button type="button" onClick={() => {
                if (message.file) saveFile(new Blob([message.file.data], { type: "application/octet-stream" }), message.file.name);
              }}>Download {message.file.name}</button>}
            </div>)}
          </div>
          <form onSubmit={event => {
            event.preventDefault();
            if (!draft.trim()) return;
            const text = draft;
            void perform(async current => {
              await current.send("chat:send", { text });
              setDraft(value => value === text ? "" : value);
            });
          }}>
            <label htmlFor="meeting-message">Message</label>
            <textarea id="meeting-message" value={draft} maxLength={1000} rows={2}
              disabled={!active || !self?.canChat} onChange={event => setDraft(event.target.value)} />
            <div className={styles.actions}>
              {emojis.map(emoji => <button key={emoji} type="button" aria-label={`Insert ${emoji}`} disabled={!active || !self?.canChat}
                onClick={() => setDraft(text => (text + emoji).slice(0, 1000))}>{emoji}</button>)}
              <button type="submit" disabled={!active || !self?.canChat || !draft.trim()}>Send</button>
            </div>
            <label className={styles.file}>Share a file (up to 512 KB)
              <input type="file" disabled={!active || !self?.canChat} onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                void perform(async current => {
                  if (!file.size || file.size > 512 * 1024) throw new Error("Choose a non-empty file up to 512 KB.");
                  await current.send("chat:send", { file: { name: file.name, data: await file.arrayBuffer() } });
                });
              }} />
            </label>
            {self && !self.canChat && <p>The host disabled chat for you.</p>}
          </form>
        </>}
      </aside>
    </div>}
  </main>;
}

export default function Meetings({ roomId }: { roomId: string }) {
  return <MeetingRoom key={roomId} id={roomId} />;
}
