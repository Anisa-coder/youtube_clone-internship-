"use client";
/* eslint-disable @next/next/no-img-element */

import { useRef, useState } from "react";
import { Camera } from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/components/auth-context";
import ProfileNav from "@/components/profile-nav";
import { api, avatarUrl } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";

export default function ProfileOverview() {
  const { user, loading, signIn, refreshUser } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [privacyBusy, setPrivacyBusy] = useState(false);
  if (loading) return <p className="state-message">Loading your profile…</p>;
  if (!user) return <div className="state-message"><p>Sign in to view your profile.</p><button className="load-more" onClick={signIn}>Sign in with Google</button></div>;
  const tier = user.subscription.tier;

  async function updatePicture(file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
      setError("Choose a JPEG, PNG, or WebP image up to 5 MB."); return;
    }
    setUploading(true); setError("");
    const body = new FormData(); body.set("picture", file);
    try {
      await api("/auth/picture", { method: "PATCH", body });
      await refreshUser();
      notifySuccess("Profile picture updated.");
    } catch (cause) { setError(notifyError(cause, "Could not update profile picture.")); }
    finally { setUploading(false); if (input.current) input.current.value = ""; }
  }

  async function updateCountryVisibility(displayCountry: boolean) {
    setPrivacyBusy(true); setError("");
    try {
      await api("/auth/privacy", { method: "PATCH", body: JSON.stringify({ displayCountry }) });
      await refreshUser();
      notifySuccess(displayCountry ? "Country is visible on your comments." : "Country is hidden from your comments.");
    } catch (cause) { setError(notifyError(cause, "Could not update comment privacy.")); }
    finally { setPrivacyBusy(false); }
  }

  return <div className="profile-container">
    <ProfileNav />
    <section className="profile-card">
      <div className="profile-picture-editor">
        <div className="profile-avatar-large">{user.picture ? <img src={avatarUrl(user.picture)} alt={`${user.name}'s profile`} /> : <span aria-hidden="true">{user.name.charAt(0).toUpperCase() || "U"}</span>}</div>
        <input ref={input} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => void updatePicture(event.target.files?.[0])} />
        <button type="button" aria-label="Change profile picture" disabled={uploading} onClick={() => input.current?.click()}><Camera size={17} />{uploading ? "Uploading…" : "Change"}</button>
      </div>
      <div><h1>{user.name}</h1><p>@{user.username}</p><p>{user.email}</p></div>
    </section>
    {error && <p className="account-form-message is-error" role="alert">{error}</p>}
    <section className="profile-panel profile-privacy">
      <div><h2>Comment location</h2><p>Show your country on comments. Your city, IP address, and coordinates are always private.</p></div>
      <label><input type="checkbox" checked={user.displayCountry !== false} disabled={privacyBusy} onChange={event => void updateCountryVisibility(event.target.checked)} /> Show my country</label>
    </section>
    <div className="profile-grid">
      <section className="profile-panel"><h2>Subscription</h2><p className="plan-name">{tier ? `${tier[0].toUpperCase()}${tier.slice(1)}` : "Free"}</p><p>{tier && user.subscription.expiresAt ? `Active until ${new Date(user.subscription.expiresAt).toLocaleDateString("en-IN")}` : "30 minutes of watch time and one public-video download per day."}</p><Link href="/profile/subscription">Manage subscription</Link></section>
      <section className="profile-panel"><h2>Your library</h2><p>Review downloaded videos and your remaining allowance.</p><Link href="/profile/downloads">View downloads</Link></section>
      <section className="profile-panel"><h2>Creator Studio</h2><p>Upload videos and manage your channel content.</p><Link href="/studio">Open Creator Studio</Link></section>
    </div>
  </div>;
}
