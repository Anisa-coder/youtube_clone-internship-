"use client";

import { useEffect, useState, type FormEvent } from "react";
import { KeyRound, Mail, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { api, signIn } from "@/lib/api";
import { useAuth } from "@/components/auth-context";
import { notifyError } from "@/lib/notify";

type OtpStatus = { email: string; expiresAt: string; attemptsRemaining: number; locked: boolean; emailStatus: "pending" | "sent" | "failed"; canResendAt: number };

export default function OtpVerification() {
  const router = useRouter();
  const { refreshUser } = useAuth();
  const [status, setStatus] = useState<OtpStatus | null>(null);
  const [code, setCode] = useState("");
  const [trustDevice, setTrustDevice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    api<OtpStatus>("/auth/otp/status").then(setStatus).catch(cause => setMessage(cause instanceof Error ? cause.message : "No verification is pending."));
  }, []);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) { setMessage("Enter the 6-digit code from your email."); return; }
    setBusy(true); setMessage("");
    try {
      const result = await api<{ redirectTo: string }>("/auth/otp/verify", { method: "POST", body: JSON.stringify({ code, trustDevice }) });
      await refreshUser();
      const destination = new URL(result.redirectTo || "/", window.location.origin);
      const meeting = /^\/meetings(?:\/[a-f0-9]{24})?$/.test(destination.pathname);
      router.replace(destination.origin === window.location.origin && meeting ? destination.pathname : "/");
    } catch (cause) {
      setMessage(notifyError(cause, "Could not verify this login."));
      api<OtpStatus>("/auth/otp/status").then(setStatus).catch(() => undefined);
    } finally { setBusy(false); }
  }

  async function resend() {
    setBusy(true); setMessage("");
    try {
      const result = await api<Pick<OtpStatus, "expiresAt" | "attemptsRemaining" | "emailStatus" | "canResendAt">>("/auth/otp/resend", { method: "POST" });
      setStatus(current => current ? { ...current, ...result, locked: false } : current);
      setCode(""); setMessage("A new verification code was sent.");
    } catch (cause) { setMessage(notifyError(cause, "Could not resend the code.")); }
    finally { setBusy(false); }
  }

  const expired = status ? new Date(status.expiresAt).getTime() <= now : false;
  return <section className="otp-card" aria-labelledby="otp-title">
    <div className="otp-icon"><ShieldCheck /></div>
    <h1 id="otp-title">Verify this login</h1>
    <p>{status ? status.emailStatus === "failed" ? <>We could not send a code to <strong>{status.email}</strong>. Check the email configuration or request another code.</> : <>We sent a 6-digit code to <strong>{status.email}</strong>.</> : "Checking your verification request…"}</p>
    {status && status.emailStatus === "sent" && !status.locked && !expired && <form onSubmit={verify}>
      <label htmlFor="login-otp"><Mail size={18} />Verification code</label>
      <input id="login-otp" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} autoFocus />
      <label className="trust-device-option"><input type="checkbox" checked={trustDevice} onChange={event => setTrustDevice(event.target.checked)} /><span><strong>Trust this device</strong><small>Skip email verification on this browser for future logins.</small></span></label>
      <button type="submit" disabled={busy || code.length !== 6}><KeyRound size={18} />{busy ? "Verifying…" : "Verify and continue"}</button>
    </form>}
    {message && <p className="otp-message" role="status">{message}</p>}
    {status && <p className="otp-meta">{status.locked ? "This challenge is locked after three failed attempts." : `${status.attemptsRemaining} verification attempts remaining.`}</p>}
    <div className="otp-secondary-actions">
      {status && !status.locked && <button type="button" disabled={busy || now < status.canResendAt} onClick={() => void resend()}>Resend code</button>}
      {(status?.locked || expired || !status) && <button type="button" onClick={signIn}>Start a new sign-in</button>}
    </div>
  </section>;
}
