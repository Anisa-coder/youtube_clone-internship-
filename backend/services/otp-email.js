function escapeHtml(value) {
  return String(value).replace(/[&<>'"]/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);
}

export async function sendLoginOtp(config, { challenge, user, code, context }) {
  if (!config.resendApiKey || !config.emailFrom) throw new Error("Login OTP email is not configured");
  const place = [context.city, context.state, context.country].filter(Boolean).join(", ") || "an unknown location";
  const subject = "Your login verification code";
  const text = `Hello ${user.name || "there"},\n\nYour verification code is ${code}. It expires in ${config.otpTtlMinutes} minutes.\n\nLogin details: ${context.browser} ${context.browserVersion}, ${context.operatingSystem}, ${context.deviceType}, IP ${context.ipAddress}, ${place}.\n\nIf this was not you, do not share this code.`;
  const html = `<h1>Verify your login</h1><p>Hello ${escapeHtml(user.name || "there")},</p><p>Your verification code is:</p><p style="font-size:32px;font-weight:700;letter-spacing:8px">${escapeHtml(code)}</p><p>It expires in ${config.otpTtlMinutes} minutes.</p><p><strong>Login details</strong><br>${escapeHtml(`${context.browser} ${context.browserVersion}`)} · ${escapeHtml(context.operatingSystem)} · ${escapeHtml(context.deviceType)}<br>IP ${escapeHtml(context.ipAddress)} · ${escapeHtml(place)}</p><p>If this was not you, do not share this code.</p>`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(10000),
    headers: { Authorization: `Bearer ${config.resendApiKey}`, "Content-Type": "application/json", "Idempotency-Key": `login-otp/${challenge._id}/${challenge.resendCount}` },
    body: JSON.stringify({ from: config.emailFrom, to: [user.email], subject, text, html, reply_to: config.supportEmail || undefined }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || `Resend failed (${response.status})`);
  return payload.id || "";
}
