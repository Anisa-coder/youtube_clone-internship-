"use client";

import { formatTimestamp } from "@/lib/format-timestamp";

import { useEffect, useState, type FormEvent } from "react";
import { FileClock, Search } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { api, type Page } from "@/lib/api";
import { notifyError } from "@/lib/notify";

type DownloadLog = {
  id: string; userId: string; videoId: string; username: string; userName: string; email: string; videoTitle: string;
  timestamp: string; completedAt: string | null; ipAddress: string; deviceInformation: string; browser: string;
  subscriptionPlan: string; status: string; failureReason: string;
};

export default function DownloadLogs() {
  const { user, loading, signIn } = useAuth();
  const [items, setItems] = useState<DownloadLog[]>([]);
  const [status, setStatus] = useState("all");
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user?.isAdmin) return;
    let active = true;
    api<Page<DownloadLog>>(`/api/admin/download-logs?page=${page}&limit=30&status=${status}&q=${encodeURIComponent(query)}`)
      .then(result => { if (active) { setItems(result.items); setTotal(result.total); setError(""); } })
      .catch(cause => { if (active) setError(notifyError(cause, "Could not load download logs.")); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [user, status, query, page]);

  function search(event: FormEvent) {
    event.preventDefault(); setBusy(true); setPage(1); setQuery(draft.trim());
  }

  if (loading) return <p className="state-message">Checking moderator access…</p>;
  if (!user) return <div className="state-message"><p>Sign in with a moderator account.</p><button className="load-more" onClick={signIn}>Sign in</button></div>;
  if (!user.isAdmin) return <p className="state-message" role="alert">Moderator access is required.</p>;

  return <div className="download-log-page">
    <header className="download-log-header"><div><FileClock size={30} /><div><h1>Download logs</h1><p>Review completed, failed, and blocked download activity.</p></div></div><strong>{total} records</strong></header>
    <div className="download-log-filters">
      <label>Status <select value={status} onChange={event => { setBusy(true); setStatus(event.target.value); setPage(1); }}>
        {['all', 'authorized', 'downloading', 'completed', 'failed', 'blocked'].map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}
      </select></label>
      <form onSubmit={search}><input value={draft} onChange={event => setDraft(event.target.value)} placeholder="User ID, video ID, IP, browser…" aria-label="Search download logs" /><button type="submit" aria-label="Search"><Search size={18} /></button></form>
    </div>
    {error && <p className="account-form-message is-error" role="alert">{error}</p>}
    {busy ? <p className="state-message">Loading download logs…</p> : items.length === 0 ? <p className="state-message">No download activity matches these filters.</p> :
      <div className="download-log-table-wrap"><table className="download-log-table">
        <thead><tr><th>Time</th><th>User</th><th>Video</th><th>Network and device</th><th>Plan</th><th>Status</th></tr></thead>
        <tbody>{items.map(item => <tr key={item.id}>
          <td><strong>{formatTimestamp(item.timestamp, "en-IN")}</strong>{item.completedAt && <small>Completed {formatTimestamp(item.completedAt, "en-IN")}</small>}</td>
          <td><strong>{item.userName || item.username || "Unknown user"}</strong><small>{item.email}</small><code>{item.userId}</code></td>
          <td><strong>{item.videoTitle || "Unavailable video"}</strong><code>{item.videoId}</code></td>
          <td><strong>{item.ipAddress}</strong><small>{item.deviceInformation} · {item.browser}</small></td>
          <td><span className="log-plan">{item.subscriptionPlan}</span></td>
          <td><span className={`download-status status-${item.status}`}>{item.status}</span>{item.failureReason && <small>{item.failureReason}</small>}</td>
        </tr>)}</tbody>
      </table></div>}
    <div className="log-pagination"><button disabled={page === 1 || busy} onClick={() => { setBusy(true); setPage(current => current - 1); }}>Previous</button><span>Page {page}</span><button disabled={page * 30 >= total || busy} onClick={() => { setBusy(true); setPage(current => current + 1); }}>Next</button></div>
  </div>;
}
