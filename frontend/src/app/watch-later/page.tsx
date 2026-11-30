"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth-context";
import VideoCard from "@/components/video-card";
import { notifyError } from "@/lib/notify";
import { api, type Page, type Video } from "@/lib/api";

type Entry = { savedAt: string; video: Video };

export default function WatchLaterPage() {
  const { user, loading: authLoading, signIn } = useAuth();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!user) return;
    let active = true;
    api<Page<Entry>>(`/api/me/watch-later?page=${page}&limit=20`)
      .then(result => { if (active) { setEntries(previous => page === 1 ? result.items : [...previous, ...result.items]); setTotal(result.total); setError(""); } })
      .catch(cause => { if (active) setError(notifyError(cause, "Could not load watch later.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user, authLoading, page]);

  return <main className="content">
    <h1 className="section-heading">Watch later</h1>
    {authLoading ? <p className="state-message">Checking your account…</p> : !user ?
      <div className="state-message"><p>Sign in to see your saved videos.</p><button className="load-more" onClick={signIn}>Sign in with Google</button></div> : <>
        {loading && <p className="state-message">Loading saved videos…</p>}
        {error && <p className="account-form-message is-error" role="alert">{error}</p>}
        {!loading && !error && entries.length === 0 && <p className="state-message">You have not saved any videos yet.</p>}
        <div className="video-grid">{entries.map(entry => <VideoCard key={entry.video.id} video={entry.video} />)}</div>
        {!loading && entries.length < total && <button className="load-more" onClick={() => { setLoading(true); setPage(current => current + 1); }}>Load more</button>}
      </>}
  </main>;
}
