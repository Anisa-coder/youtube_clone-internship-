"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoaderCircle, MoreVertical, Trash2, Upload, X } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { api, ApiError, type Channel as ChannelType, type Page, type Video, type VideoCategory } from "@/lib/api";
import VideoCard from "@/components/video-card";
import ChannelAvatar from "@/components/channel-avatar";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/notify";

function appendSubtitle(body: FormData, fields: FormData, required = false) {
  const subtitle = fields.get("subtitle");
  if (!(subtitle instanceof File) || !subtitle.name) {
    if (required) throw new Error("Choose a WebVTT (.vtt) subtitle file.");
    return;
  }
  if (!/\.vtt$/i.test(subtitle.name) || !subtitle.size || subtitle.size > 1024 * 1024) {
    throw new Error("Choose a non-empty .vtt file up to 1 MB.");
  }
  const language = String(fields.get("subtitleLanguage") ?? "").trim() || "en";
  try {
    if (language.length > 35) throw new RangeError();
    new Intl.Locale(language);
  } catch {
    throw new Error("Enter a valid language code, such as en or hi.");
  }
  body.set("subtitle", subtitle);
  body.set("subtitleLanguage", language);
}

function SubtitleFields({ required = false, error, clearError }: { required?: boolean; error: string; clearError: () => void }) {
  const id = useId();
  return <>
    <label className="account-field" htmlFor={`${id}-file`}>{required ? "Subtitle file" : "Subtitles (optional)"}
      <input id={`${id}-file`} name="subtitle" type="file" accept=".vtt,text/vtt" required={required}
        aria-describedby={`${id}-file-hint ${id}-error`} onChange={clearError} />
    </label>
    <p className="account-form-hint" id={`${id}-file-hint`}>One WebVTT (.vtt) file up to 1 MB.</p>
    <label className="account-field" htmlFor={`${id}-language`}>Subtitle language code
      <input id={`${id}-language`} name="subtitleLanguage" defaultValue="en" maxLength={35}
        aria-describedby={`${id}-language-hint ${id}-error`} onChange={clearError} />
    </label>
    <p className="account-form-hint" id={`${id}-language-hint`}>For example, en for English or hi for Hindi.</p>
    <div id={`${id}-error`} role="alert">
      {error && <p className="account-form-message is-error">{error}</p>}
    </div>
  </>;
}

function VideoSubtitleUpload({ video, onAttached, onDone }: { video: Video; onAttached: (language: string) => void; onDone: () => void }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  async function attachSubtitle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const body = new FormData();
    try {
      appendSubtitle(body, new FormData(event.currentTarget), true);
      setUploading(true);
      const result = await api<{ subtitleLanguage: string }>(`/api/videos/${video.id}/subtitles`, { method: "POST", body });
      onAttached(result.subtitleLanguage);
      notifySuccess("Subtitles added.");
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload subtitles.");
    } finally {
      setUploading(false);
    }
  }

  if (video.subtitleLanguage) return <p className="account-form-hint" role="status">Subtitles have already been added ({video.subtitleLanguage}).</p>;
  return <form onSubmit={attachSubtitle}>
      <fieldset disabled={uploading}>
        <SubtitleFields required error={error} clearError={() => setError("")} />
        <div className="account-form-actions">
          <button type="button" onClick={onDone}>Cancel</button>
          <button type="submit">{uploading ? "Uploading…" : "Upload subtitles"}</button>
        </div>
      </fieldset>
    </form>;
}

function ReleaseSchedule({ video, onSaved, onDone }: { video: Video; onSaved: (video: Video) => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const local = (value: string | null) => value ? new Date(new Date(value).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); const fields = new FormData(event.currentTarget);
    const value = (name: string) => { const raw = String(fields.get(name) || ""); return raw ? new Date(raw).toISOString() : null; };
    try { const result = await api<{ video: Video }>(`/api/videos/${video.id}/release`, { method: "PATCH", body: JSON.stringify({ paidReleaseAt: value("paidReleaseAt"), publicReleaseAt: value("publicReleaseAt") }) }); onSaved(result.video); notifySuccess("Release schedule saved."); onDone(); }
    catch (cause) { setError(notifyError(cause, "Could not save release schedule.")); } finally { setBusy(false); }
  }
  return <form onSubmit={save}><fieldset disabled={busy}><label className="account-field">Paid release<input name="paidReleaseAt" type="datetime-local" defaultValue={local(video.paidReleaseAt)} /></label><label className="account-field">Public release<input name="publicReleaseAt" type="datetime-local" defaultValue={local(video.publicReleaseAt)} /></label><p className="account-form-hint">If public release is empty, it defaults to 24 hours after paid release.</p>{error && <p className="account-form-message is-error" role="alert">{error}</p>}<div className="account-form-actions"><button type="button" onClick={onDone}>Cancel</button><button type="submit">{busy ? "Saving…" : "Save schedule"}</button></div></fieldset></form>;
}

function CreatorVideoActions({ video, categories, onUpdated, onCategoryCreated, onDeleted }: { video: Video; categories: VideoCategory[]; onUpdated: (video: Video) => void; onCategoryCreated: (category: VideoCategory) => void; onDeleted: (videoId: string) => void }) {
  const [menuOpen, setMenuOpen] = useState(false), [action, setAction] = useState<"subtitle" | "schedule" | "category" | "delete" | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const wrap = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null), dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    menu.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const outside = (event: MouseEvent) => { if (!wrap.current?.contains(event.target as Node)) { setMenuOpen(false); trigger.current?.focus(); } };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setMenuOpen(false); trigger.current?.focus(); } };
    document.addEventListener("mousedown", outside); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", outside); document.removeEventListener("keydown", escape); };
  }, [menuOpen]);
  useEffect(() => {
    if (!action) return;
    dialog.current?.querySelector<HTMLElement>("input, select, button")?.focus();
    const handleKeys = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setAction(null); trigger.current?.focus(); return; }
      if (event.key !== "Tab" || !dialog.current) return;
      const focusable = Array.from(dialog.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href]'));
      if (!focusable.length) return;
      const first = focusable[0], last = focusable.at(-1)!;
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKeys); return () => document.removeEventListener("keydown", handleKeys);
  }, [action]);
  const open = (next: typeof action) => { setMenuOpen(false); setError(""); setAction(next); };
  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); const fields = new FormData(event.currentTarget);
    try {
      let categoryId = String(fields.get("categoryId") || "");
      const customName = String(fields.get("customName") || "").trim();
      if (customName) { const result = await api<{ category: VideoCategory }>("/api/categories", { method: "POST", body: JSON.stringify({ name: customName }) }); onCategoryCreated(result.category); categoryId = result.category.id; }
      const result = await api<{ video: Video }>(`/api/videos/${video.id}/category`, { method: "PATCH", body: JSON.stringify({ categoryId: categoryId || null }) });
      onUpdated(result.video); notifySuccess("Video category updated."); setAction(null); trigger.current?.focus();
    } catch (cause) { setError(notifyError(cause, "Could not update category.")); } finally { setBusy(false); }
  }
  async function deleteVideo() {
    setBusy(true); setError("");
    try {
      await api<void>(`/api/videos/${video.id}`, { method: "DELETE" });
      onDeleted(video.id); notifySuccess("Video deleted."); setAction(null);
    } catch (cause) { setError(notifyError(cause, "Could not delete video.")); } finally { setBusy(false); }
  }
  return <div className="creator-actions" ref={wrap}>
    <button ref={trigger} className="creator-actions-trigger" type="button" aria-label={`More options for ${video.name}`} aria-expanded={menuOpen} onClick={event => { event.preventDefault(); setMenuOpen(value => !value); }}><MoreVertical aria-hidden="true" /></button>
    {menuOpen && <div ref={menu} className="creator-actions-menu" role="menu" onKeyDown={event => { if (!["ArrowDown", "ArrowUp"].includes(event.key)) return; event.preventDefault(); const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button")); const index = items.indexOf(document.activeElement as HTMLButtonElement); items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus(); }}><button role="menuitem" type="button" onClick={() => open("subtitle")}>{video.subtitleLanguage ? `Subtitles added (${video.subtitleLanguage})` : "Add subtitles"}</button><button role="menuitem" type="button" onClick={() => open("schedule")}>Release schedule</button><button role="menuitem" type="button" onClick={() => open("category")}>Edit category</button><button className="is-danger" role="menuitem" type="button" onClick={() => open("delete")}><Trash2 aria-hidden="true" />Delete video</button></div>}
    {action && <div className="creator-dialog-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) { setAction(null); trigger.current?.focus(); } }}><div ref={dialog} className="creator-dialog" role="dialog" aria-modal="true" aria-labelledby={`creator-dialog-${video.id}`}><div className="creator-dialog-header"><h2 id={`creator-dialog-${video.id}`}>{action === "subtitle" ? "Add subtitles" : action === "schedule" ? "Release schedule" : action === "category" ? "Video category" : "Delete video?"}</h2><button type="button" aria-label="Close dialog" onClick={() => { setAction(null); trigger.current?.focus(); }}><X aria-hidden="true" /></button></div>
      {action === "subtitle" && <VideoSubtitleUpload video={video} onAttached={subtitleLanguage => onUpdated({ ...video, subtitleLanguage })} onDone={() => setAction(null)} />}
      {action === "schedule" && <ReleaseSchedule video={video} onSaved={onUpdated} onDone={() => setAction(null)} />}
      {action === "category" && <form onSubmit={saveCategory}><fieldset disabled={busy}><label className="account-field">Category<select name="categoryId" defaultValue={video.category?.id || ""}><option value="">Uncategorized</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}{category.custom && category.owner ? ` · @${category.owner.handle}` : ""}</option>)}</select></label><p className="account-form-hint">Or create a custom category for your channel.</p><label className="account-field">New custom category<input name="customName" maxLength={60} /></label>{error && <p className="account-form-message is-error" role="alert">{error}</p>}<div className="account-form-actions"><button type="button" onClick={() => setAction(null)}>Cancel</button><button type="submit">{busy ? "Saving…" : "Save category"}</button></div></fieldset></form>}
      {action === "delete" && <div className="creator-delete-confirm"><p><strong>{video.name}</strong> will be permanently deleted, including its subtitles, processed media, comments, reactions, and watch data.</p>{error && <p className="account-form-message is-error" role="alert">{error}</p>}<div className="account-form-actions"><button type="button" disabled={busy} onClick={() => setAction(null)}>Cancel</button><button className="danger-button" type="button" disabled={busy} onClick={() => void deleteVideo()}>{busy ? "Deleting…" : "Delete permanently"}</button></div></div>}
    </div></div>}
  </div>;
}

export default function Channel({ studio = false }: { studio?: boolean }) {
  const router = useRouter();
  const { user, loading: authLoading, signIn } = useAuth();
  const [channel, setChannel] = useState<ChannelType | null>(null);
  const [videos, setVideos] = useState<Video[]>([]);
  const [videoPage, setVideoPage] = useState(1);
  const [videoTotal, setVideoTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [processingVideo, setProcessingVideo] = useState<Video | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [subtitleError, setSubtitleError] = useState("");
  const [categories, setCategories] = useState<VideoCategory[]>([]);
  const [uploadCategoryId, setUploadCategoryId] = useState("");
  const [uploadCategoryName, setUploadCategoryName] = useState("");
  const [dragging, setDragging] = useState(false);
  const [tab, setTab] = useState("Videos");
  const fileInput = useRef<HTMLInputElement>(null);

  async function loadVideos(channelId: string, page = 1) {
    const result = await api<Page<Video>>(`/api/videos?channelId=${channelId}&page=${page}&limit=20`);
    setVideos(previous => page === 1 ? result.items : [...previous, ...result.items]);
    setVideoPage(page);
    setVideoTotal(result.total);
  }

  useEffect(() => {
    if (authLoading) return;
    if (!user) return;
    let active = true;
    api<{ channel: ChannelType }>("/api/channels/me")
      .then(async ({ channel }) => {
        if (!active) return;
        setChannel(channel);
        await Promise.all([loadVideos(channel.id), api<{ items: VideoCategory[] }>("/api/channels/me/categories").then(result => setCategories(result.items))]);
      })
      .catch(cause => {
        if (active && !(cause instanceof ApiError && cause.status === 404)) setError(notifyError(cause, "Could not load channel."));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user, authLoading]);

  useEffect(() => {
    if (!studio) return;
    const preventFileNavigation = (event: DragEvent) => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); };
    window.addEventListener("dragover", preventFileNavigation); window.addEventListener("drop", preventFileNavigation);
    return () => { window.removeEventListener("dragover", preventFileNavigation); window.removeEventListener("drop", preventFileNavigation); };
  }, [studio]);

  useEffect(() => {
    const processingVideoId = processingVideo?.id;
    if (!processingVideoId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const pollProcessingStatus = async () => {
      try {
        const result = await api<{ video: Video }>(`/api/videos/${processingVideoId}`);
        if (!active) return;
        if (result.video.processingStatus === "ready") {
          setProcessingVideo(null);
          setMessage("Video is ready. Opening the player…");
          notifySuccess("Video processing completed.");
          router.push(`/watch/${processingVideoId}`);
          return;
        }
        if (result.video.processingStatus === "failed") {
          setProcessingVideo(null);
          setError("The video was uploaded, but processing failed. You can retry it from the video page.");
          if (channel) await loadVideos(channel.id);
          return;
        }
        setProcessingVideo(result.video);
        timer = setTimeout(pollProcessingStatus, 1500);
      } catch {
        if (active) timer = setTimeout(pollProcessingStatus, 3000);
      }
    };

    timer = setTimeout(pollProcessingStatus, 1000);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [processingVideo?.id, channel, router]);

  function selectFile(files: FileList | File[] | null) {
    setError("");
    if (files && files.length !== 1) { setError("Drop or choose exactly one video file."); notifyWarning("Choose exactly one video file."); return; }
    const file = files?.[0];
    if (!file) return;
    if (!["video/mp4", "video/webm"].includes(file.type) || !file.size || file.size > 500 * 1024 * 1024) {
      setError("Choose an MP4 or WebM video up to 500 MB.");
      notifyWarning("Choose an MP4 or WebM video up to 500 MB.");
      return;
    }
    setSelectedFile(file);
  }

  async function uploadVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setSubtitleError("");
    if (!selectedFile || !thumbnail) { setError("Choose a video and thumbnail."); notifyWarning("Choose a video and thumbnail."); return; }
    if (!["image/jpeg", "image/png", "image/webp"].includes(thumbnail.type) || !thumbnail.size || thumbnail.size > 5 * 1024 * 1024) {
      setError("Choose a JPEG, PNG, or WebP thumbnail up to 5 MB."); notifyWarning("Choose a JPEG, PNG, or WebP thumbnail up to 5 MB."); return;
    }
    const form = event.currentTarget;
    const fields = new FormData(form);
    const body = new FormData();
    try {
      appendSubtitle(body, fields);
    } catch (cause) {
      setSubtitleError(cause instanceof Error ? cause.message : "Check the subtitle file.");
      return;
    }
    body.set("video", selectedFile);
    body.set("thumbnail", thumbnail);
    body.set("name", String(fields.get("name") ?? "").trim());
    body.set("description", String(fields.get("description") ?? "").trim());
    setUploading(true);
    try {
      let categoryId = uploadCategoryId;
      const customName = uploadCategoryName.trim();
      if (customName) {
        const { category } = await api<{ category: VideoCategory }>("/api/categories", {
          method: "POST",
          body: JSON.stringify({ name: customName }),
        });
        setCategories(previous => [...previous, category]);
        setUploadCategoryId(category.id);
        setUploadCategoryName("");
        categoryId = category.id;
      }
      if (categoryId) body.set("categoryId", categoryId);
      const result = await api<{ video: Video }>("/api/videos", { method: "POST", body });
      form.reset();
      setUploadCategoryId("");
      setUploadCategoryName("");
      setSelectedFile(null);
      setThumbnail(null);
      if (fileInput.current) fileInput.current.value = "";
      if (channel) await loadVideos(channel.id);
      if (result.video.processingStatus === "ready") {
        setMessage("Video is ready. Opening the player…");
        notifySuccess("Video uploaded and processed successfully.");
        router.push(`/watch/${result.video.id}`);
      } else if (result.video.processingStatus === "failed") {
        setError("The video was uploaded, but processing failed. You can retry it from the video page.");
      } else {
        setProcessingVideo(result.video);
      }
    } catch (cause) {
      if (cause instanceof ApiError && /subtitle|webvtt/i.test(cause.message)) {
        setSubtitleError(cause.message);
      } else {
        setError(notifyError(cause, "Upload failed."));
      }
    } finally {
      setUploading(false);
    }
  }

  if (authLoading || (user && loading)) return <div className="channel-container state-message">Loading your channel…</div>;
  if (!user) return <div className="channel-container state-message"><p>Sign in with Google to view your channel.</p><button className="load-more" onClick={signIn}>Sign in with Google</button></div>;
  if (!channel && !error) return <div className="channel-container state-message"><p>You have not created a channel yet.</p><Link className="channel-edit" href="/studio/channel/create">Create your channel</Link></div>;
  if (!channel) return <p className="state-message" role="alert">{error}</p>;

  return <div className="channel-container">
    <div className="channel-color-strip" aria-hidden="true" />
    <header className="channel-header">
      <ChannelAvatar className="channel-profile-avatar" name={channel.name} picture={user.picture || channel.picture} />
      <div className="channel-profile-text"><h1>{channel.name}</h1><p className="profile-handle">@{channel.handle}</p><p className="profile-bio">{channel.description || "Add your first video."}</p></div>
    </header>
    {!studio && <div className="channel-studio-actions"><Link className="channel-edit" href="/studio">Manage videos in Creator Studio</Link></div>}
    {!studio && <nav className="channel-tabs" aria-label="Channel sections">
      {["Videos", "About"].map(name => <button type="button" key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}
    </nav>}
    <div className="channel-body">
      {(studio || tab === "Videos") && <>
        {studio && <section className="channel-upload" id="upload" aria-labelledby="upload-heading">
          <h2 id="upload-heading">Upload a video</h2>
          <input ref={fileInput} className="sr-only" tabIndex={-1} aria-label="Select a video file" type="file" accept="video/mp4,video/webm" disabled={uploading || Boolean(processingVideo)} onChange={event => selectFile(event.target.files)} />
          <button type="button" className={`channel-dropzone${dragging ? " dragging" : ""}`} disabled={uploading || Boolean(processingVideo)} onClick={() => fileInput.current?.click()}
            onDragEnter={event => { event.preventDefault(); if (!uploading && !processingVideo) setDragging(true); }}
            onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
            onDragLeave={event => { event.preventDefault(); if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
            onDrop={event => { event.preventDefault(); setDragging(false); if (!uploading && !processingVideo) selectFile(Array.from(event.dataTransfer.files)); }}>
            <Upload size={46} strokeWidth={1.8} aria-hidden="true" />
            <strong>{selectedFile?.name || "Choose a video file"}</strong>
            <span>Drag and drop or click to select an MP4 or WebM file</span>
            <small>Up to 500 MB</small>
          </button>
          {selectedFile && <form onSubmit={uploadVideo}>
            <fieldset disabled={uploading}>
              <label className="account-field" htmlFor="video-title">Title *
                <input id="video-title" name="name" defaultValue={selectedFile.name.replace(/\.[^.]+$/, "").slice(0, 100)} maxLength={100} required />
              </label>
              <label className="account-field" htmlFor="video-description">Description
                <textarea id="video-description" name="description" rows={3} maxLength={5000} />
              </label>
              <label className="account-field" htmlFor="video-category">Category
                <select id="video-category" value={uploadCategoryId} onChange={event => setUploadCategoryId(event.target.value)}><option value="">Uncategorized</option>{categories.map(category => <option key={category.id} value={category.id}>{category.name}{category.custom && category.owner ? ` · @${category.owner.handle}` : ""}</option>)}</select>
              </label>
              <label className="account-field" htmlFor="new-video-category">Or create a custom category
                <input id="new-video-category" value={uploadCategoryName} onChange={event => setUploadCategoryName(event.target.value)} maxLength={60} />
              </label>
              <label className="account-field" htmlFor="video-thumbnail">Thumbnail *
                <input id="video-thumbnail" type="file" accept="image/jpeg,image/png,image/webp" required onChange={event => setThumbnail(event.target.files?.[0] || null)} />
              </label>
              <p className="account-form-hint">JPEG, PNG, or WebP · Up to 5 MB</p>
              <SubtitleFields error={subtitleError} clearError={() => setSubtitleError("")} />
              <div className="account-form-actions"><button type="button" onClick={() => { setSelectedFile(null); setThumbnail(null); setSubtitleError(""); setUploadCategoryId(""); setUploadCategoryName(""); }}>Cancel</button><button type="submit">{uploading ? "Uploading…" : "Upload video"}</button></div>
            </fieldset>
          </form>}
          {processingVideo && <div className="channel-processing" role="status" aria-live="polite" aria-busy="true">
            <LoaderCircle className="processing-spinner" aria-hidden="true" />
            <div>
              <strong>Preparing {processingVideo.name}</strong>
              <span>Optimizing playback quality and previews. The player will open automatically when it is ready.</span>
            </div>
          </div>}
          {error && <p className="account-form-message is-error" role="alert">{error}</p>}
          {message && <p className="channel-upload-status" role="status">{message}</p>}
        </section>}
        {!studio && error && <p className="account-form-message is-error" role="alert">{error}</p>}
        <section className="channel-library" aria-labelledby="library-heading">
          <h2 id="library-heading">Videos ({videoTotal})</h2>
          {videos.length ? <div className="video-grid">{videos.map(video => <div className="channel-video-item" key={video.id}>
            <VideoCard video={video} />
            {studio && <CreatorVideoActions video={video} categories={categories} onUpdated={updated => setVideos(previous => previous.map(item => item.id === video.id ? { ...item, ...updated } : item))} onCategoryCreated={category => setCategories(previous => [...previous, category])} onDeleted={videoId => { setVideos(previous => previous.filter(item => item.id !== videoId)); setVideoTotal(total => Math.max(0, total - 1)); }} />}
          </div>)}</div> : <p className="state-message">Your channel has no videos yet.</p>}
          {videos.length < videoTotal && <button className="load-more" onClick={() => void loadVideos(channel.id, videoPage + 1).catch(cause => setError(notifyError(cause, "Could not load videos.")))}>Load more</button>}
        </section>
      </>}
      {!studio && tab === "About" && <section className="channel-about"><h2>About this channel</h2><p>{channel.description || "No description yet."}</p></section>}
    </div>
  </div>;
}
