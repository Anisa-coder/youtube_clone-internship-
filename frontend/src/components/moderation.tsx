"use client";

import { formatTimestamp } from "@/lib/format-timestamp";

import { useEffect, useState } from "react";

import Link from "next/link";

import { useAuth } from "@/components/auth-context";

import { api, type Page } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";

type Report = { _id: string; comment: string; reason: string; status: string; createdAt: string; textSnapshot?: string; versionSnapshot?: number | null };

type TranslationReport = { _id: string; status: string; feedback: string; comment: string; createdAt: string; translation?: { original: string; machineText?: string; googleText?: string; correction: string; target: string; version: number } };

type Event = { _id: string; kind: string; reason: string; createdAt: string; snapshot?: { text?: string }; comment?: string };

type History = { comment: { _id: string; video: string; text: string; version: number; deletedAt?: string; history: { action: string; text: string; changedAt: string }[]; moderationHistory: { action: string; at: string }[]; moderationStatus: string }; reports: Report[] };

export default function Moderation() {

  const { user, loading, signIn } = useAuth();

  const [tab, setTab] = useState<"reports" | "translations" | "events">("reports");

  const [status, setStatus] = useState("pending");

  const [kind, setKind] = useState("all");

  const [search, setSearch] = useState("");

  const [page, setPage] = useState(1);

  const [total, setTotal] = useState(0);

  const [reports, setReports] = useState<Report[]>([]);

  const [translations, setTranslations] = useState<TranslationReport[]>([]);

  const [events, setEvents] = useState<Event[]>([]);

  const [services, setServices] = useState<Record<string, boolean | number>>({});

  const [selected, setSelected] = useState<History | null>(null);

  const [corrections, setCorrections] = useState<Record<string, string>>({});

  const [error, setError] = useState("");

  const [busy, setBusy] = useState(false);

  const [revision, setRevision] = useState(0);

  useEffect(() => {

    if (!user?.isAdmin) return;

    let active = true;

    const path = tab === "reports" ? `/api/admin/reports?status=${status}&page=${page}` : tab === "translations" ? `/api/admin/translation-reports?status=${["pending", "dismissed", "all"].includes(status) ? status : "all"}&page=${page}` : `/api/admin/events?kind=${kind}&page=${page}&q=${encodeURIComponent(search)}`;

    api<Page<Report | TranslationReport | Event>>(path).then(result => {

      if (!active) return;

      setTotal(result.total);

      if (tab === "reports") setReports(result.items as Report[]);

      if (tab === "translations") setTranslations(result.items as TranslationReport[]);

      if (tab === "events") setEvents(result.items as Event[]);

    }).catch(cause => { if (active) setError(notifyError(cause, "Could not load moderation records.")); });

    return () => { active = false; };

  }, [user, tab, status, kind, search, page, revision]);

  useEffect(() => { if (user?.isAdmin) api<Record<string, boolean | number>>("/api/admin/services").then(setServices).catch(cause => notifyError(cause, "Could not load service status.")); }, [user]);

  async function inspect(id: string) { try { setSelected(await api<History>(`/api/admin/comments/${id}/history`)); } catch (cause) { setError(notifyError(cause, "Could not load history.")); } }

  async function decide(path: string, body: object) {

    setBusy(true); setError("");

    try { await api(path, { method: "PATCH", body: JSON.stringify(body) }); notifySuccess("Decision saved."); setRevision(value => value + 1); if (selected) await inspect(selected.comment._id); }

    catch (cause) { setError(notifyError(cause, "Could not save decision.")); }

    finally { setBusy(false); }

  }

  async function restore() {

    if (!selected) return;

    setBusy(true);

    try { await api(`/api/admin/comments/${selected.comment._id}/restore`, { method: "POST" }); await inspect(selected.comment._id); setRevision(value => value + 1); notifySuccess("Comment restored."); }

    catch (cause) { setError(notifyError(cause, "Could not restore comment.")); }

    finally { setBusy(false); }

  }

  if (loading) return <p>Loadingâ€¦</p>;

  if (!user) return <p><button onClick={signIn}>Sign in</button> to review reports.</p>;

  if (!user.isAdmin) return <p>Administrator access required.</p>;

  return <section className="moderation-portal">

    <h1>Comment moderation</h1>

    <p>Services: {Object.entries(services).map(([name, value]) => `${name}: ${value ? "ready" : "unavailable"}`).join(" Â· ")}</p>

    <nav className="comment-actions" aria-label="Moderation sections">

      <button type="button" aria-pressed={tab === "reports"} onClick={() => { setTab("reports"); setPage(1); }}>Content reports</button>

      <button type="button" aria-pressed={tab === "translations"} onClick={() => { setTab("translations"); setPage(1); }}>Translation reports</button>

      <button type="button" aria-pressed={tab === "events"} onClick={() => { setTab("events"); setPage(1); }}>Activity log</button>

    </nav>

    {tab !== "events" ? <label>Status <select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}><option value="pending">Pending</option><option value="dismissed">Passed / dismissed</option><option value="hidden">Deleted</option><option value="all">All</option></select></label> : <label>Event <select value={kind} onChange={event => { setKind(event.target.value); setPage(1); }}><option value="all">All</option><option value="automated_block">Automated blocks</option><option value="translation_failure">Translation failures</option><option value="comment_reported">Reports</option><option value="report_reviewed">Decisions</option></select></label>}

    {tab === "events" && <label>Search log <input value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder="Reason, action, or comment ID" /></label>}

    {error && <p role="alert" className="account-form-message is-error">{error}</p>}

    <div className="moderation-grid"><div className="moderation-list">

      {tab === "reports" && (reports.length ? reports.map(report => <article key={report._id}>

        <strong>{report.reason.replaceAll("_", " ")}</strong><p>Reported {formatTimestamp(report.createdAt)}</p>

        <p dir="auto">Reported version {report.versionSnapshot ?? "unavailable"}: {report.textSnapshot || "Legacy snapshot unavailable"}</p>

        <button onClick={() => void inspect(report.comment)}>View current comment and history</button>

        {report.status === "pending" && <div className="comment-actions"><button disabled={busy} onClick={() => void decide(`/api/admin/reports/${report._id}`, { action: "pass" })}>Pass</button><button disabled={busy} onClick={() => void decide(`/api/admin/reports/${report._id}`, { action: "delete", ...(selected?.comment._id === report.comment ? { version: selected.comment.version } : {}) })}>Delete</button></div>}

      </article>) : <p>No reports.</p>)}

      {tab === "translations" && (translations.length ? translations.map(report => <article key={report._id}>

        <strong>Translation to {report.translation?.target || "unknown"}</strong><p>{report.status} Â· {formatTimestamp(report.createdAt)}</p>

        <p dir="auto">Original: {report.translation?.original}</p><p dir="auto">Machine translation: {report.translation?.machineText || report.translation?.googleText}</p><p>Feedback: {report.feedback || "None"}</p>

        {report.status === "pending" && <><input aria-label="Corrected translation" value={corrections[report._id] || ""} onChange={event => setCorrections(previous => ({ ...previous, [report._id]: event.target.value }))} /><div className="comment-actions"><button disabled={busy} onClick={() => void decide(`/api/admin/translation-reports/${report._id}`, { action: "dismiss" })}>Dismiss</button><button disabled={busy || !corrections[report._id]?.trim()} onClick={() => void decide(`/api/admin/translation-reports/${report._id}`, { action: "correct", correction: corrections[report._id] })}>Save correction</button></div></>}

      </article>) : <p>No translation reports.</p>)}

      {tab === "events" && (events.length ? events.map(event => <article key={event._id}><strong>{event.kind.replaceAll("_", " ")}</strong><p>{formatTimestamp(event.createdAt)} Â· {event.reason}</p><p dir="auto">{event.snapshot?.text}</p></article>) : <p>No events.</p>)}

      <div className="comment-actions"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page} of {Math.max(1, Math.ceil(total / 20))}</span><button disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Next</button></div>

    </div>{selected && <section className="moderation-history"><h2>Comment history</h2><Link href={`/watch/${selected.comment.video}`}>View video</Link><p dir="auto">{selected.comment.text || "[Comment deleted]"}</p><p>Status: {selected.comment.moderationStatus} · version {selected.comment.version}</p>{selected.comment.moderationStatus === "hidden" && !selected.comment.deletedAt && <button disabled={busy} onClick={() => void restore()}>Restore</button>}

      <h3>Earlier versions</h3>{selected.comment.history.map((entry, index) => <p dir="auto" key={index}>{entry.action} Â· {formatTimestamp(entry.changedAt)}: {entry.text}</p>)}

      <h3>Reports</h3>{selected.reports.map(report => <p key={report._id}>{report.reason} Â· {report.status} Â· version {report.versionSnapshot ?? "unavailable"}</p>)}

      <h3>Moderation actions</h3>{selected.comment.moderationHistory.map((entry, index) => <p key={index}>{entry.action} Â· {formatTimestamp(entry.at)}</p>)}

    </section>}</div>

  </section>;

}
