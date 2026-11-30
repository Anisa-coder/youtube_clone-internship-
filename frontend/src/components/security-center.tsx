"use client";

import { useEffect, useState } from "react";
import { Laptop, MapPin, MonitorSmartphone, ShieldCheck, Smartphone, Tablet, Trash2 } from "lucide-react";
import ProfileNav from "@/components/profile-nav";
import { useAuth } from "@/components/auth-context";
import { api, type SecurityOverview } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";

const date = (value: string) => new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
const deviceIcon = (type: string) => type === "Mobile" ? <Smartphone /> : type === "Tablet" ? <Tablet /> : <Laptop />;
const location = (item: { city: string; state: string; country: string }) => [item.city, item.state, item.country].filter(Boolean).join(", ") || "Approximate location unavailable";

export default function SecurityCenter() {
  const { user, loading, signIn } = useAuth();
  const [data, setData] = useState<SecurityOverview | null>(null);
  const [busy, setBusy] = useState("");
  const userId = user?.id;

  async function load() {
    setData(await api<SecurityOverview>("/auth/security"));
  }

  useEffect(() => {
    if (!userId) return;
    let active = true;
    api<SecurityOverview>("/auth/security")
      .then(result => { if (active) setData(result); })
      .catch(cause => notifyError(cause, "Could not load security activity."));
    return () => { active = false; };
  }, [userId]);
  if (loading) return <p className="state-message">Loading account security…</p>;
  if (!user) return <div className="state-message"><p>Sign in to review account security.</p><button className="load-more" onClick={signIn}>Sign in with Google</button></div>;
  if (!data) return <p className="state-message">Loading account security…</p>;

  async function removeDevice(id: string) {
    setBusy(id);
    try { await api(`/auth/security/trusted-devices/${id}`, { method: "DELETE" }); await load(); notifySuccess("Trusted device removed."); }
    catch (cause) { notifyError(cause, "Could not remove this trusted device."); }
    finally { setBusy(""); }
  }

  async function revokeSession(id: string, current: boolean) {
    setBusy(id);
    try {
      await api(`/auth/security/sessions/${id}`, { method: "DELETE" });
      if (current) {
        // A full reload clears the in-memory auth context after the server destroys this session.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/"); return;
      }
      await load(); notifySuccess("Session signed out.");
    } catch (cause) { notifyError(cause, "Could not revoke this session."); }
    finally { setBusy(""); }
  }

  async function revokeOthers() {
    setBusy("others");
    try { const result = await api<{ revoked: number }>("/auth/security/sessions/revoke-others", { method: "POST" }); await load(); notifySuccess(`${result.revoked} other session${result.revoked === 1 ? "" : "s"} signed out.`); }
    catch (cause) { notifyError(cause, "Could not revoke other sessions."); }
    finally { setBusy(""); }
  }

  return <div className="profile-container security-center">
    <ProfileNav />
    <div className="profile-title"><div><h1>Account security</h1><p>Review login attempts, trusted devices, and active sessions.</p></div></div>

    <section className="security-section">
      <div className="security-section-heading"><MonitorSmartphone /><div><h2>Sessions</h2><p>Sign out a device you no longer recognize or use.</p></div><button type="button" disabled={busy === "others"} onClick={() => void revokeOthers()}>Sign out other sessions</button></div>
      <ul className="security-list">{data.sessions.map(session => <li key={session.id}>
        <div className="security-device-icon">{deviceIcon(session.deviceType)}</div>
        <div><strong>{session.browser} {session.browserVersion} on {session.operatingSystem}</strong><span>{session.deviceModel || session.deviceType} · IP {session.ipAddress}</span><span><MapPin size={13} />{location(session)}</span></div>
        <div className="security-list-end"><span>{session.current ? "This device" : session.active ? "Active" : "Ended"}</span><small>Last active {date(session.lastSeenAt)} IST</small>{session.active && <button type="button" disabled={busy === session.id} onClick={() => void revokeSession(session.id, session.current)}>Sign out</button>}</div>
      </li>)}</ul>
    </section>

    <section className="security-section">
      <div className="security-section-heading"><ShieldCheck /><div><h2>Trusted devices</h2><p>These browsers can skip OTP verification for up to {data.trustedDeviceDays} days.</p></div></div>
      {data.trustedDevices.length ? <ul className="security-list">{data.trustedDevices.map(device => <li key={device.id}>
        <div className="security-device-icon">{deviceIcon(device.deviceType)}</div>
        <div><strong>{device.name}</strong><span>{device.browser} {device.browserVersion} · {device.operatingSystem} {device.operatingSystemVersion}</span><span>Last IP {device.lastUsedIp}</span></div>
        <div className="security-list-end"><small>Trusted until {date(device.expiresAt)} IST</small><button type="button" disabled={busy === device.id} onClick={() => void removeDevice(device.id)}><Trash2 size={15} />Remove</button></div>
      </li>)}</ul> : <p className="security-empty">No trusted devices.</p>}
    </section>

    <section className="security-section">
      <div className="security-section-heading"><ShieldCheck /><div><h2>Login history</h2><p>Google sign-ins, OTP results, device details, public IP addresses, and approximate IP locations.</p></div></div>
      <ul className="security-list login-attempt-list">{data.loginHistory.map(record => <li key={record.id}>
        <div className="security-device-icon">{deviceIcon(record.deviceType)}</div>
        <div><strong>{record.browser} {record.browserVersion} on {record.operatingSystem} {record.operatingSystemVersion}</strong><span>{[record.deviceVendor, record.deviceModel].filter(Boolean).join(" ") || record.deviceType} · IP {record.ipAddress}</span><span><MapPin size={13} />{location(record)}{record.latitude !== null && record.longitude !== null ? ` · ${record.latitude.toFixed(2)}, ${record.longitude.toFixed(2)}` : ""}</span></div>
        <div className="security-list-end"><span className={`security-status status-${record.status}`}>{record.status.replaceAll("_", " ")}</span><small>{date(record.loggedInAt)} IST</small>{record.otpFailedAttempts > 0 && <small>{record.otpFailedAttempts} failed OTP attempt{record.otpFailedAttempts === 1 ? "" : "s"}</small>}</div>
      </li>)}</ul>
    </section>
  </div>;
}
