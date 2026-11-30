"use client";

import { formatTimestamp } from "@/lib/format-timestamp";

import { useEffect, useState, type FormEvent } from "react";
import { ReceiptText, Search } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { api, type BillingRecord, type Page } from "@/lib/api";
import { notifyError } from "@/lib/notify";

type Log = BillingRecord & { userId: string; userName: string; username: string; email: string };
export default function SubscriptionLogs() {
  const { user, loading, signIn } = useAuth();
  const [items, setItems] = useState<Log[]>([]), [status, setStatus] = useState("all"), [draft, setDraft] = useState(""), [query, setQuery] = useState("");
  const [page, setPage] = useState(1), [total, setTotal] = useState(0), [busy, setBusy] = useState(true), [error, setError] = useState("");
  useEffect(() => {
    if (!user?.isAdmin) return;
    let active = true;
    api<Page<Log>>(`/api/admin/subscription-logs?page=${page}&limit=30&status=${status}&q=${encodeURIComponent(query)}`).then(result => { if (active) { setItems(result.items); setTotal(result.total); } }).catch(cause => setError(notifyError(cause, "Could not load subscription logs."))).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [user, page, status, query]);
  const search = (event: FormEvent) => { event.preventDefault(); setPage(1); setQuery(draft.trim()); };
  if (loading) return <p className="state-message">Checking moderator access…</p>;
  if (!user) return <div className="state-message"><p>Sign in with a moderator account.</p><button className="load-more" onClick={signIn}>Sign in</button></div>;
  if (!user.isAdmin) return <p className="state-message" role="alert">Moderator access is required.</p>;
  return <div className="download-log-page"><header className="download-log-header"><div><ReceiptText size={30} /><div><h1>Subscription logs</h1><p>Payments, renewals, invoices, and plan changes.</p></div></div><strong>{total} records</strong></header>
    <div className="download-log-filters"><label>Status <select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>{["all", "created", "authorized", "paid", "failed", "refunded", "canceled"].map(value => <option key={value}>{value}</option>)}</select></label><form onSubmit={search}><input value={draft} onChange={event => setDraft(event.target.value)} placeholder="Payment, order, invoice, user…" /><button aria-label="Search"><Search size={18} /></button></form></div>
    {error && <p className="account-form-message is-error">{error}</p>}{busy ? <p className="state-message">Loading records…</p> : <div className="download-log-table-wrap"><table className="download-log-table"><thead><tr><th>Invoice</th><th>User</th><th>Transaction</th><th>Provider IDs</th><th>Validity / renewal</th><th>Status</th></tr></thead><tbody>{items.map(item => <tr key={item.id}><td><strong>{item.invoiceNumber}</strong><small>{formatTimestamp(item.createdAt, "en-IN")}</small><small>{new Intl.NumberFormat("en-IN", { style: "currency", currency: item.currency }).format(item.amountInPaise / 100)}</small></td><td><strong>{item.userName || item.username}</strong><small>{item.email}</small><code>{item.userId}</code></td><td><strong>{item.kind}</strong><small>{item.fromTier ? `${item.fromTier} → ` : ""}{item.tier}</small></td><td><small>Payment: {item.paymentId || "—"}</small><small>Order: {item.orderId || "—"}</small><small>Subscription: {item.subscriptionId || "—"}</small></td><td><small>{item.startsAt ? new Date(item.startsAt).toLocaleDateString("en-IN") : "—"} – {item.expiresAt ? new Date(item.expiresAt).toLocaleDateString("en-IN") : "—"}</small><small>Next: {item.nextRenewalAt ? new Date(item.nextRenewalAt).toLocaleDateString("en-IN") : "—"}</small></td><td><span className={`download-status status-${item.status}`}>{item.status}</span><small>Email: {item.emailStatus}</small>{item.failureReason && <small>{item.failureReason}</small>}{item.emailError && <small>{item.emailError}</small>}</td></tr>)}</tbody></table></div>}
    <div className="log-pagination"><button disabled={page === 1 || busy} onClick={() => setPage(value => value - 1)}>Previous</button><span>Page {page}</span><button disabled={page * 30 >= total || busy} onClick={() => setPage(value => value + 1)}>Next</button></div>
  </div>;
}
