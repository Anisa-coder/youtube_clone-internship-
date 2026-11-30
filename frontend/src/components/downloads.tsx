"use client";

import { formatTimestamp } from "@/lib/format-timestamp";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download as DownloadIcon, RefreshCw } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import ProfileNav from "@/components/profile-nav";
import { api, mediaUrl, type DownloadEntry, type DownloadQuota } from "@/lib/api";
import { notifyError } from "@/lib/notify";

type DownloadPage = { items: DownloadEntry[]; total: number; page: number; limit: number; quota: DownloadQuota };

function bytes(value: number) {
  if (!value) return "Calculating…";
  const units = ["B", "KB", "MB", "GB"];
  const position = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** position).toFixed(position ? 1 : 0)} ${units[position]}`;
}

export default function Downloads() {
  const { user, loading: authLoading, signIn } = useAuth();
  const [entries, setEntries] = useState<DownloadEntry[]>([]);
  const [quota, setQuota] = useState<DownloadQuota | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async (nextPage = 1) => {
    const result = await api<DownloadPage>(`/api/me/downloads?page=${nextPage}&limit=20`);
    setEntries(previous => nextPage === 1 ? result.items : [...previous, ...result.items]);
    setQuota(result.quota); setTotal(result.total); setPage(nextPage); setError("");
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) return;
    let active = true;
    api<DownloadPage>("/api/me/downloads?page=1&limit=20")
      .then(result => { if (active) { setEntries(result.items); setQuota(result.quota); setTotal(result.total); setPage(1); setError(""); } })
      .catch(cause => { if (active) setError(notifyError(cause, "Could not load downloads.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user, authLoading, load]);

  async function downloadAgain(entry: DownloadEntry) {
    if (!entry.video) return;
    setBusy(entry.id); setError("");
    try {
      const result = await api<{ download: { fileUrl: string } }>(`/api/videos/${entry.video.id}/downloads`, { method: "POST", body: JSON.stringify({}) });
      const link = document.createElement("a"); link.href = mediaUrl(result.download.fileUrl); link.style.display = "none";
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => void load().catch(() => undefined), 1200);
    } catch (cause) { setError(notifyError(cause, "Could not start download.")); }
    finally { setBusy(""); }
  }

  if (authLoading) return <p className="state-message">Checking your account…</p>;
  if (!user) return <div className="state-message"><p>Sign in to view your downloads.</p><button className="load-more" onClick={signIn}>Sign in with Google</button></div>;
  return <div className="profile-container">
    <ProfileNav />
    <div className="profile-title"><div><h1>Downloads</h1><p>Your private download history</p></div></div>
    {quota && <section className="quota-card" aria-label="Download quota">
      <div><span>{quota.plan === "free" ? "Free plan" : `${quota.plan[0].toUpperCase()}${quota.plan.slice(1)} plan`}</span><strong>{quota.remaining} of {quota.limit} remaining</strong></div>
      <progress max={Math.max(1, quota.limit)} value={quota.used}>{quota.used} of {quota.limit} used</progress>
      <small>{`Resets ${formatTimestamp(quota.resetsAt, "en-IN", quota.timezone)} · Each video can only be downloaded once`}</small>
    </section>}
    {error && <p className="account-form-message is-error" role="alert">{error}</p>}
    {loading ? <p className="state-message">Loading downloads…</p> : entries.length === 0 ? <p className="state-message">You have not downloaded any videos yet.</p> :
      <div className="download-list">{entries.map(entry => <article key={entry.id} className="download-row">
        {entry.video ? <Link href={`/watch/${entry.video.id}`} className="download-thumbnail">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={mediaUrl(entry.video.thumbnailUrl)} alt="" />
        </Link> : <div className="download-thumbnail unavailable" />}
        <div className="download-details"><h2>{entry.video?.name || "Video unavailable"}</h2><p>{formatTimestamp(entry.downloadDate, "en-IN")}</p><p>{bytes(entry.fileSize)} · Downloaded with {entry.plan === "free" ? "Free" : entry.plan[0].toUpperCase() + entry.plan.slice(1)}</p></div>
        <span className={`download-status status-${entry.status}`}>{entry.status}</span>
        {entry.video && entry.status !== "completed" && entry.status !== "downloading" && <button type="button" className="download-again" disabled={busy === entry.id} onClick={() => void downloadAgain(entry)}>
          {entry.status === "failed" ? <RefreshCw size={17} /> : <DownloadIcon size={17} />}{busy === entry.id ? "Starting…" : entry.status === "failed" ? "Retry" : "Continue download"}
        </button>}
      </article>)}</div>}
    {entries.length < total && <button className="load-more" onClick={() => void load(page + 1).catch(cause => setError(notifyError(cause, "Could not load more downloads.")))}>Load more</button>}
  </div>;
}
