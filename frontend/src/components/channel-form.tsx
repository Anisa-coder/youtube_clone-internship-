"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Video } from "lucide-react";
import { useNavigation } from "@/components/navigation-context";
import { useAuth } from "@/components/auth-context";
import { api, ApiError, type Channel } from "@/lib/api";
import { notifyError } from "@/lib/notify";

export default function ChannelForm({ returnTo = "/channel" }: { returnTo?: string }) {
  const router = useRouter();
  const { closeSidebar } = useNavigation();
  const { user, loading, signIn } = useAuth();
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(true);
  const [existing, setExisting] = useState<Channel | null>(null);

  useEffect(() => {
    if (!user) return;
    api<{ channel: Channel }>("/api/channels/me")
      .then(({ channel }) => setExisting(channel))
      .catch(error => {
        if (!(error instanceof ApiError && error.status === 404)) setMessage(notifyError(error, "Could not load channel."));
      }).finally(() => setChecking(false));
  }, [user]);

  async function createChannel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSaving(true);
    setMessage("");
    try {
      await api<{ channel: Channel }>("/api/channels", { method: "POST", body: JSON.stringify({
        name: String(data.get("channelName") ?? "").trim(),
        handle: String(data.get("handle") ?? "").trim(),
        description: String(data.get("bio") ?? "").trim(),
      }) });
      if (window.matchMedia("(max-width: 900px)").matches) closeSidebar();
      router.push(returnTo);
    } catch (error) {
      setMessage(notifyError(error, "Could not create channel."));
    } finally {
      setSaving(false);
    }
  }

  if (loading || (user && checking)) return <p className="state-message">Checking your account…</p>;
  if (!user) return <div className="state-message"><p>Sign in with Google to create a channel.</p><button className="load-more" onClick={signIn}>Sign in with Google</button></div>;
  if (existing) return <div className="state-message"><p>You already have a channel: {existing.name}.</p><button className="load-more" onClick={() => router.push(returnTo)}>Open your channel</button></div>;

  return <form className="account-form" onSubmit={createChannel}>
    <p className="account-form-hint">Fields marked * are required.</p>
    <div className="account-sections"><section className="account-panel" aria-labelledby="channel-heading">
      <h2 id="channel-heading"><Video size={20} aria-hidden="true" />Channel details</h2>
      <label className="account-field" htmlFor="profile-channel">Channel name *
        <input id="profile-channel" name="channelName" placeholder="Enter your channel name" maxLength={100} required />
      </label>
      <label className="account-field" htmlFor="profile-handle">Handle *
        <input id="profile-handle" name="handle" placeholder="@yourhandle" maxLength={31} pattern="@?[a-zA-Z0-9_]{3,30}" title="Use 3–30 letters, numbers, or underscores, optionally starting with @" required />
      </label>
      <p className="account-form-hint">Handles must be unique and cannot be changed yet.</p>
      <label className="account-field" htmlFor="profile-bio">Channel description
        <textarea id="profile-bio" name="bio" placeholder="What is your channel about?" rows={4} maxLength={500} />
      </label>
    </section></div>
    <div className="account-form-actions"><button type="reset">Clear</button><button type="submit" disabled={saving}>{saving ? "Creating…" : "Create channel"}</button></div>
    {message && <p className="account-form-message is-error" role="alert">{message}</p>}
  </form>;
}
