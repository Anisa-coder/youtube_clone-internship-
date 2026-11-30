"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import MentionComposer from "@/components/mention-composer";
import ChannelAvatar from "@/components/channel-avatar";
import RelativeTime from "@/components/relative-time";
import { api, ApiError, type Comment, type Page } from "@/lib/api";
import { protectedWrite } from "@/lib/recaptcha";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/notify";

type Sort = "newest" | "oldest" | "most_liked" | "most_relevant";
type ReplyBucket = { items: Comment[]; page: number; total: number };
type ReplyTarget = { id: string; rootId: string; username: string };

const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "hi", name: "Hindi" },
  { code: "bn", name: "Bengali" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "pt", name: "Portuguese" },
  { code: "ta", name: "Tamil" },
  { code: "te", name: "Telugu" },
  { code: "mr", name: "Marathi" },
  { code: "gu", name: "Gujarati" },
  { code: "kn", name: "Kannada" },
  { code: "ml", name: "Malayalam" },
  { code: "pa", name: "Punjabi" },
  { code: "ar", name: "Arabic" },
  { code: "zh", name: "Chinese" },
  { code: "ja", name: "Japanese" },
] as const;

function CommentText({ comment }: { comment: Comment }) {
  if (comment.deleted) return <em>Comment deleted</em>;
  if (comment.hidden) return <em>Comment hidden by a moderator</em>;
  const known = new Set(comment.mentions);
  return <p dir="auto">{comment.text.split(/(@[a-z0-9_]{3,30})/gi).map((part, index) =>
    part.startsWith("@") && known.has(part.slice(1).toLowerCase())
      ? <strong className="comment-mention" key={index}>{part}</strong>
      : <span key={index}>{part}</span>
  )}</p>;
}

export default function Comments({ videoId }: { videoId: string }) {
  const { user, signIn, updateUsername, updateLanguage } = useAuth();
  const [comments, setComments] = useState<Comment[]>([]);
  const [replies, setReplies] = useState<Record<string, ReplyBucket>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState("");
  const [replyDraft, setReplyDraft] = useState("");
  const [replyTarget, setReplyTarget] = useState<ReplyTarget | null>(null);
  const [sort, setSort] = useState<Sort>("newest");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [showUsernameForm, setShowUsernameForm] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState("spam");
  const [translations, setTranslations] = useState<Record<string, { id: string; text: string; version: number }>>({});
  const [shownTranslations, setShownTranslations] = useState<Set<string>>(new Set());
  const [translationFeedback, setTranslationFeedback] = useState<Record<string, string>>({});

  function showSubmissionError(cause: unknown, fallback: string) {
    const message = notifyError(cause, fallback);
    // Moderation rejections are already announced by the toast. Keeping the
    // same message in page state would also render a second alert banner.
    setError(cause instanceof ApiError && cause.code === "PROFANITY" ? "" : message);
  }

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    api<Page<Comment>>("/api/videos/" + videoId + "/comments?page=" + page + "&limit=20&sort=" + sort)
      .then(result => { if (active) {
        setComments(previous => page === 1 ? result.items : [...previous, ...result.items]);
        setTotal(result.total);
        setError("");
      } })
      .catch(cause => { if (active) setError(notifyError(cause, "Could not load comments.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [videoId, page, sort, revision]);

  function refresh() {
    setPage(1);
    setRevision(current => current + 1);
  }

  async function loadReplies(rootId: string, nextPage = 1) {
    try {
      const result = await api<Page<Comment>>("/api/comments/" + rootId + "/replies?page=" + nextPage + "&limit=20");
      setReplies(previous => ({
        ...previous,
        [rootId]: {
          items: nextPage === 1 ? result.items : [...(previous[rootId]?.items || []), ...result.items],
          page: nextPage, total: result.total,
        },
      }));
    } catch (cause) {
      setError(notifyError(cause, "Could not load replies."));
    }
  }

  function toggleReplies(rootId: string) {
    if (!expanded.has(rootId) && !replies[rootId]) void loadReplies(rootId);
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(rootId)) next.delete(rootId); else next.add(rootId);
      return next;
    });
  }

  async function addComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim()) return;
    setSaving(true);
    setError("");
    try {
      await protectedWrite("/api/videos/" + videoId + "/comments", { text: draft.trim() }, "POST", "comment_post");
      setDraft("");
      refresh();
    } catch (cause) { showSubmissionError(cause, "Could not post comment."); }
    finally { setSaving(false); }
  }

  function startReply(comment: Comment, rootId: string) {
    if (!user) { signIn(); return; }
    setReplyTarget({ id: comment.id, rootId, username: comment.author.username });
    setReplyDraft(comment.id === rootId ? "" : "@" + comment.author.username + " ");
  }

  async function addReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!replyTarget || !replyDraft.trim()) return;
    setSaving(true);
    setError("");
    try {
      const { comment } = await protectedWrite<{ comment: Comment }>("/api/comments/" + replyTarget.id + "/replies", { text: replyDraft.trim() }, "POST", "comment_post");
      const rootId = replyTarget.rootId;
      setReplies(previous => {
        const bucket = previous[rootId] || { items: [], page: 1, total: 0 };
        return { ...previous, [rootId]: { ...bucket, items: [...bucket.items, comment], total: bucket.total + 1 } };
      });
      setComments(previous => previous.map(item => item.id === rootId ? { ...item, replyCount: item.replyCount + 1 } : item));
      setExpanded(previous => new Set(previous).add(rootId));
      setReplyTarget(null);
      setReplyDraft("");
      if (sort === "most_relevant") refresh();
    } catch (cause) { showSubmissionError(cause, "Could not post reply."); }
    finally { setSaving(false); }
  }

  function updateLocal(id: string, change: (comment: Comment) => Comment) {
    setComments(previous => previous.map(comment => comment.id === id ? change(comment) : comment));
    setReplies(previous => Object.fromEntries(Object.entries(previous).map(([key, bucket]) =>
      [key, { ...bucket, items: bucket.items.map(comment => comment.id === id ? change(comment) : comment) }]
    )));
  }

  async function editComment(comment: Comment) {
    if (!editDraft.trim()) return;
    setSaving(true);
    setError("");
    try {
      const result = await protectedWrite<{ comment: Comment }>("/api/comments/" + comment.id, { text: editDraft.trim(), version: comment.version }, "PATCH", "comment_edit");
      updateLocal(comment.id, previous => ({ ...previous, text: result.comment.text, mentions: result.comment.mentions, editedAt: result.comment.editedAt, version: result.comment.version }));
      setEditingId(null);
      setEditDraft("");
    } catch (cause) { showSubmissionError(cause, "Could not edit comment."); refresh(); }
    finally { setSaving(false); }
  }

  async function deleteComment(comment: Comment) {
    setError("");
    try {
      await api<void>("/api/comments/" + comment.id, { method: "DELETE", body: JSON.stringify({ version: comment.version }) });
      updateLocal(comment.id, previous => ({ ...previous, text: "", deleted: true, version: previous.version + 1, likes: 0, dislikes: 0, myReaction: null }));
      if (sort === "most_liked" || sort === "most_relevant") refresh();
    } catch (cause) { setError(notifyError(cause, "Could not delete comment.")); refresh(); }
  }

  async function reportComment(comment: Comment) {
    if (!user) { signIn(); return; }
    setError(""); setSaving(true);
    try {
      const result = await api<{ duplicate: boolean }>("/api/comments/" + comment.id + "/reports", {
        method: "POST", body: JSON.stringify({ reason: reportReason }),
      });
      if (result.duplicate) notifyWarning("You already reported this comment.");
      else notifySuccess("Report sent for administrator review.");
      setReportingId(null);
    } catch (cause) { setError(notifyError(cause, "Could not report comment.")); }
    finally { setSaving(false); }
  }

  async function react(comment: Comment, type: "like" | "dislike") {
    if (!user) { signIn(); return; }
    if (comment.deleted) return;
    setError("");
    try {
      const next = comment.myReaction === type ? null : type;
      await api("/api/comments/" + comment.id + "/reaction", next
        ? { method: "PUT", body: JSON.stringify({ type: next }) }
        : { method: "DELETE" });
      updateLocal(comment.id, previous => ({
        ...previous, myReaction: next,
        likes: previous.likes + (next === "like" ? 1 : 0) - (previous.myReaction === "like" ? 1 : 0),
        dislikes: previous.dislikes + (next === "dislike" ? 1 : 0) - (previous.myReaction === "dislike" ? 1 : 0),
      }));
      if (sort === "most_liked" || sort === "most_relevant") refresh();
    } catch (cause) { setError(notifyError(cause, "Could not save reaction.")); }
  }

  async function changeUsername(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await updateUsername(usernameDraft);
      setShowUsernameForm(false);
    } catch (cause) { setError(notifyError(cause, "Could not update username.")); }
    finally { setSaving(false); }
  }

  async function showTranslation(comment: Comment) {
    if (!user) { signIn(); return; }
    setError("");
    try {
      const result = await api<{ translation: { id: string; text: string; version: number } }>("/api/comments/" + comment.id + "/translate", { method: "POST", body: JSON.stringify({ target: user.language || "en" }) });
      setTranslations(previous => ({ ...previous, [comment.id]: result.translation }));
      setShownTranslations(previous => new Set(previous).add(comment.id));
    } catch (cause) { setError(notifyError(cause, "Could not translate comment.")); }
  }

  async function reportTranslation(comment: Comment) {
    const translation = translations[comment.id]; if (!translation) return;
    try {
      const result = await api<{ duplicate: boolean }>("/api/translations/" + translation.id + "/reports", { method: "POST", body: JSON.stringify({ feedback: translationFeedback[comment.id] || "" }) });
      if (result.duplicate) notifyWarning("You already reported this translation.");
      else notifySuccess("Translation report sent to administrators.");
    } catch (cause) { setError(notifyError(cause, "Could not report translation.")); }
  }

  function renderComment(comment: Comment, rootId: string) {
    const owner = user?.id === comment.author.id;
    const canModify = owner && !comment.deleted && !comment.hidden && now < new Date(comment.editExpiresAt).getTime();
    return <article className="comment" key={comment.id}>
      <ChannelAvatar className="avatar comment-avatar" name={comment.author.name} picture={comment.author.picture} />
      <div className="comment-content">
        <h3>{comment.author.name} <span>@{comment.author.username}{comment.author.country ? ` · ${comment.author.country}` : ""} · <RelativeTime value={comment.createdAt} />{comment.editedAt ? " · edited" : ""}</span></h3>
        {editingId === comment.id ? <form onSubmit={event => { event.preventDefault(); void editComment(comment); }}>
          <MentionComposer id={"edit-" + comment.id} value={editDraft} onChange={setEditDraft} placeholder="Edit your comment…" />
          <div className="comment-actions"><button type="button" onClick={() => setEditingId(null)}>Cancel</button><button type="submit" disabled={!editDraft.trim() || saving}>Save</button></div>
        </form> : shownTranslations.has(comment.id) && translations[comment.id]?.version === comment.version
          ? <p dir="auto">{translations[comment.id].text}</p> : <CommentText comment={comment} />}
        {!comment.deleted && !comment.hidden && <div className="comment-controls">
          <button type="button" aria-pressed={comment.myReaction === "like"} aria-label={"Like comment by " + comment.author.name} onClick={() => void react(comment, "like")}><ThumbsUp size={16} fill={comment.myReaction === "like" ? "currentColor" : "none"} /> {comment.likes}</button>
          <button type="button" aria-pressed={comment.myReaction === "dislike"} aria-label={"Dislike comment by " + comment.author.name} onClick={() => void react(comment, "dislike")}><ThumbsDown size={16} fill={comment.myReaction === "dislike" ? "currentColor" : "none"} /> {comment.dislikes}</button>
          <button type="button" onClick={() => startReply(comment, rootId)}>Reply</button>
          {shownTranslations.has(comment.id) ? <button type="button" onClick={() => setShownTranslations(previous => { const next = new Set(previous); next.delete(comment.id); return next; })}>Show original</button> : <button type="button" onClick={() => void showTranslation(comment)}>Translate</button>}
          {!owner && <button type="button" onClick={() => { if (!user) { signIn(); return; } setReportingId(reportingId === comment.id ? null : comment.id); }}>Report</button>}
          {canModify && <><button type="button" onClick={() => { setEditingId(comment.id); setEditDraft(comment.text); }}>Edit</button>
            <button type="button" onClick={() => void deleteComment(comment)}>Delete</button></>}
        </div>}
        {shownTranslations.has(comment.id) && translations[comment.id] && <div className="comment-report"><input aria-label="Translation feedback" placeholder="What is wrong with this translation?" value={translationFeedback[comment.id] || ""} onChange={event => setTranslationFeedback(previous => ({ ...previous, [comment.id]: event.target.value }))} /><button type="button" onClick={() => void reportTranslation(comment)}>Report translation</button></div>}
        {reportingId === comment.id && <div className="comment-report"><label>Reason <select value={reportReason} onChange={event => setReportReason(event.target.value)}><option value="inappropriate">Inappropriate</option><option value="spam">Spam</option><option value="harassment">Harassment</option><option value="offensive_content">Offensive content</option></select></label><button type="button" disabled={saving} onClick={() => void reportComment(comment)}>Submit report</button><button type="button" onClick={() => setReportingId(null)}>Cancel</button></div>}
        {canModify && <small className="comment-deadline">Edit or delete until {new Date(comment.editExpiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</small>}
      </div>
    </article>;
  }

  return <section className="comments" aria-labelledby="comments-heading">
    <div className="comments-header"><h2 id="comments-heading">{total} Comments</h2>
      <label>Sort by <select value={sort} onChange={event => { setSort(event.target.value as Sort); setPage(1); setLoading(true); }}>
        <option value="newest">Newest</option><option value="oldest">Oldest</option>
        <option value="most_liked">Most liked</option><option value="most_relevant">Most relevant</option>
      </select></label>
    </div>
    {error && <p className="account-form-message is-error" role="alert">{error}</p>}
    {user ? <>
      <p className="comments-note">Language <select aria-label="Translation language" value={user.language || "en"} onChange={event => void updateLanguage(event.target.value).catch(cause => setError(notifyError(cause, "Could not update language.")))}>{LANGUAGES.map(language => <option key={language.code} value={language.code}>{language.name}</option>)}</select> {user.country ? `Detected country: ${user.country}` : ""}</p>
      <p className="comments-note">Posting as @{user.username} <button className="text-button" type="button" onClick={() => { setUsernameDraft(user.username); setShowUsernameForm(current => !current); }}>Change username</button></p>
      {showUsernameForm && <form className="username-form" onSubmit={changeUsername}>
        <label htmlFor="username-input">Username</label>
        <input id="username-input" value={usernameDraft} onChange={event => setUsernameDraft(event.target.value)} pattern="@?[a-zA-Z0-9_]{3,30}" maxLength={31} required />
        <button type="submit" disabled={saving}>Save username</button>
      </form>}
      <form className="comment-form" onSubmit={addComment}>
        <div className="avatar" aria-hidden="true">{user.name.charAt(0).toUpperCase() || "U"}</div>
        <div className="comment-input-area">
          <label htmlFor="comment-draft" className="sr-only">Add a comment</label>
          <MentionComposer id="comment-draft" value={draft} onChange={setDraft} placeholder="Add a comment… Use @ to mention someone" />
          <div className="comment-actions"><button type="button" onClick={() => setDraft("")}>Cancel</button><button type="submit" disabled={!draft.trim() || saving}>Comment</button></div>
        </div>
      </form>
    </> : <p className="comments-note"><button className="text-button" onClick={signIn}>Sign in</button> to comment or react.</p>}
    {loading && <p className="state-message">Loading comments…</p>}
    <div className="comment-list">{comments.map(comment => <div className="comment-thread" key={comment.id}>
      {renderComment(comment, comment.id)}
      {comment.replyCount > 0 && <button className="text-button reply-toggle" onClick={() => toggleReplies(comment.id)}>
        {expanded.has(comment.id) ? "Hide replies" : "View " + comment.replyCount + " replies"}
      </button>}
      {expanded.has(comment.id) && <div className="reply-list">
        {(replies[comment.id]?.items || []).map(reply => renderComment(reply, comment.id))}
        {replies[comment.id] && replies[comment.id].items.length < replies[comment.id].total &&
          <button className="text-button" onClick={() => void loadReplies(comment.id, replies[comment.id].page + 1)}>Load more replies</button>}
      </div>}
      {replyTarget?.rootId === comment.id && <form className="reply-form" onSubmit={addReply}>
        <label htmlFor={"reply-" + comment.id} className="sr-only">Write a reply</label>
        <MentionComposer id={"reply-" + comment.id} value={replyDraft} onChange={setReplyDraft} placeholder={"Reply to @" + replyTarget.username} />
        <div className="comment-actions"><button type="button" onClick={() => setReplyTarget(null)}>Cancel</button><button type="submit" disabled={!replyDraft.trim() || saving}>Reply</button></div>
      </form>}
    </div>)}</div>
    {!loading && comments.length < total && <button className="load-more" onClick={() => { setLoading(true); setPage(current => current + 1); }}>Load more comments</button>}
  </section>;
}
