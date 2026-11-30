"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Copy, Plus, Users, Video } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import { api, API_BASE } from "@/lib/api";
import styles from "./meetings-menu.module.css";

export default function MeetingsMenu({ onOpen }: { onOpen?: () => void }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [invite, setInvite] = useState("");
  const [created, setCreated] = useState<{ id: string; url: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [kind, setKind] = useState<"group" | "direct">("group");

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: Event) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  async function createMeeting() {
    setError("");
    if (!user) {
      setError("Sign in to create a meeting.");
      return;
    }
    setCreating(true);
    try {
      const { id } = await api<{ id: string }>("/api/meetings", { method: "POST", body: JSON.stringify({ kind }) });
      setCreated({ id, url: new URL(`/meetings/${id}`, window.location.origin).href });
      setCopied(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create a meeting.");
    } finally {
      setCreating(false);
    }
  }

  function joinMeeting(roomId: string) {
    sessionStorage.setItem(`meeting-requested:${roomId}`, "1");
    setOpen(false);
    router.push(`/meetings/${roomId}`);
  }

  function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const value = invite.trim();
    let roomId = value.toLowerCase();
    if (!/^[a-f0-9]{24}$/.test(roomId)) {
      try {
        const url = new URL(value, window.location.origin);
        const match = /^\/meetings\/([a-f0-9]{24})\/?$/.exec(url.pathname);
        if (url.origin !== window.location.origin || !match) throw new Error();
        roomId = match[1];
      } catch {
        setError("Enter a valid meeting code or an invite link from this site.");
        return;
      }
    }
    joinMeeting(roomId);
  }

  async function copyInvite() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.url);
      setCopied(true);
    } catch {
      setError("Could not copy automatically. Select and copy the invite link below.");
    }
  }

  return <div className={styles.container} ref={container}>
    <button type="button" className={styles.trigger} ref={trigger}
      aria-label="Meeting apps" title="Create or join a meeting" aria-expanded={open} aria-controls={id}
      onClick={() => {
        if (!open) onOpen?.();
        setOpen(!open);
      }}>
      <Video size={21} aria-hidden="true" />
    </button>
    {open && <div id={id} className={styles.popover}>
      <strong>Meetings</strong>
      <label htmlFor={`${id}-kind`}>Meeting type</label>
      <select id={`${id}-kind`} value={kind} disabled={creating} onChange={event => setKind(event.target.value as "group" | "direct")}>
        <option value="group">Group meeting</option>
        <option value="direct">One-to-one call</option>
      </select>
      <button className={styles.action} type="button" disabled={loading || creating || !user} onClick={() => void createMeeting()}>
        <Plus size={20} aria-hidden="true" /><span>{creating ? "Creating meeting…" : "Create meeting"}</span>
      </button>
      {!loading && !user && <a className={styles.action} href={`${API_BASE}/auth/google`}>Sign in to create a meeting</a>}
      {created && <section className={styles.invite} aria-label="Created meeting">
        <label htmlFor={`${id}-link`}>Invite link</label>
        <input id={`${id}-link`} value={created.url} readOnly onFocus={event => event.currentTarget.select()} />
        <p>Code: <code>{created.id}</code></p>
        <button className={styles.action} type="button" onClick={() => void copyInvite()}><Copy size={18} aria-hidden="true" />{copied ? "Copied!" : "Copy invite link"}</button>
        <button className={styles.action} type="button" onClick={() => joinMeeting(created.id)}><Video size={18} aria-hidden="true" />Start meeting</button>
      </section>}
      <form className={styles.joinForm} onSubmit={submitInvite}>
        <label htmlFor={`${id}-code`}>Meeting code or invite link</label>
        <input id={`${id}-code`} value={invite} onChange={event => setInvite(event.target.value)} placeholder="Enter code or paste link" required autoComplete="off" spellCheck={false} />
        <button className={styles.action} type="submit" disabled={!invite.trim() || loading}><Users size={20} aria-hidden="true" />Join meeting</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </div>}
  </div>;
}
