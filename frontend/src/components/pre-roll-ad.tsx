"use client";

import { useEffect, useRef, useState } from "react";
import { api, mediaUrl, type AdvertisementPlayback } from "@/lib/api";

export default function PreRollAd({ advertisement, poster, onComplete }: { advertisement: AdvertisementPlayback; poster: string; onComplete: () => void }) {
  const player = useRef<HTMLVideoElement>(null);
  const [elapsed, setElapsed] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const skipIn = Math.max(0, Math.ceil(advertisement.skipAfterSeconds - elapsed));

  useEffect(() => { void player.current?.play().catch(() => undefined); }, [advertisement.id]);

  async function finish() {
    if (finishing) return;
    setFinishing(true);
    try { await api(`/api/advertisements/${advertisement.id}/complete`, { method: "POST", body: JSON.stringify({ sessionId: advertisement.sessionId }) }); }
    catch { /* Advertisement failures never block the requested video. */ }
    finally { onComplete(); }
  }

  return <section className="pre-roll" aria-label="Advertisement">
    <video ref={player} src={mediaUrl(advertisement.url)} poster={poster} playsInline controls
      onTimeUpdate={event => setElapsed(event.currentTarget.currentTime)} onEnded={() => void finish()} onError={() => void finish()} />
    <div className="pre-roll-overlay">
      <span>Advertisement</span><strong>{advertisement.title}</strong>
      <button type="button" disabled={finishing || skipIn > 0} onClick={() => void finish()}>{skipIn > 0 ? `Skip in ${skipIn}s` : "Skip ad"}</button>
    </div>
  </section>;
}
