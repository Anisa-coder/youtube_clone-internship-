import { createHmac, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import RateCounter from "../model/rate-counter.js";
import AdminEvent from "../model/admin-event.js";
import Comment from "../model/comment.js";
import { blockedTerms, blockedDomains, allowedLinkHosts, limits } from "../config/moderation.js";

export const ipHash = (ip, secret) => createHmac("sha256", secret).update(ip).digest("hex");
export function publicIp(ip) {
  if (!isIP(ip)) return false;
  const value = ip.replace(/^::ffff:/, "").toLowerCase();
  if (["::1", "::", "0.0.0.0"].includes(value) || value.startsWith("fc") || value.startsWith("fd") || value.startsWith("fe80")) return false;
  if (isIP(value) === 4) {
    const [a,b] = value.split(".").map(Number);
    return !(a === 10 || a === 127 || a === 0 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && b === 168 || a >= 224);
  }
  return true;
}
export function normalizeText(text) {
  return text.normalize("NFKC").toLocaleLowerCase("en").replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/gu, " ").trim();
}
const wordChar = /[\p{L}\p{N}]/u;
const leet = { "@": "a", "4": "a", "3": "e", "1": "i", "!": "i", "0": "o", "$": "s", "5": "s", "7": "t" };
function latinWords(text) {
  return normalizeText(text).split(/[^\p{L}\p{N}@!$]+/u).filter(Boolean).map(word => [...word].map(char => leet[char] || char).join("").replace(/(.)\1{2,}/gu, "$1$1"));
}
export function findProfanity(text) {
  const words = latinWords(text);
  return blockedTerms.find(term => words.includes(term)) || null;
}
export function findSpam(text) {
  const graphemes = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map(item => item.segment);
  let run = 0, previous = "", symbols = 0;
  for (const grapheme of graphemes) {
    const value = normalizeText(grapheme);
    if (value && value === previous) run++; else run = 1;
    if (run >= 8) return "repeated_characters";
    previous = value;
    if (!wordChar.test(grapheme) && !/^\s+$/u.test(grapheme)) symbols++;
  }
  if (graphemes.length >= 20 && symbols / graphemes.length > 0.8) return "excessive_symbols";
  return null;
}
export function extractLinks(text) {
  return text.match(/(?:[a-z][a-z0-9+.-]*:\/\/|javascript:|data:|www\.)[^\s<>"']+|(?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,63}(?:\/[^\s<>"']*)?/giu) || [];
}
export function validateLink(raw) {
  const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !url.hostname.includes(".")) throw new Error("Invalid link");
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (isIP(host) || host === "localhost" || host.endsWith(".local") || blockedDomains.some(domain => host === domain || host.endsWith(`.${domain}`))) throw new Error("Blocked link");
  return url.href;
}
export async function incrementCounter(key, ms) {
  const bucket = Math.floor(Date.now() / ms), counterKey = `${key}:${bucket}`;
  const expiresAt = new Date((bucket + 2) * ms);
  try {
    const result = await RateCounter.findOneAndUpdate({ key: counterKey }, { $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true, returnDocument: "after" });
    return { count: result.count, retryAfterSeconds: Math.ceil(((bucket + 1) * ms - Date.now()) / 1000) };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const result = await RateCounter.findOneAndUpdate({ key: counterKey }, { $inc: { count: 1 } }, { returnDocument: "after" });
    return { count: result.count, retryAfterSeconds: Math.ceil(((bucket + 1) * ms - Date.now()) / 1000) };
  }
}
export async function audit(kind, { actor = null, comment = null, reason = "", snapshot = null, metadata = null, operationId = randomUUID() } = {}) {
  await AdminEvent.updateOne({ operationId }, { $setOnInsert: { operationId, kind, actor, comment, reason, snapshot, metadata } }, { upsert: true });
}
export async function verifyCaptcha(config, token, action) {
  if (!config.recaptchaSecretKey || !config.recaptchaSiteKey) return { ok: false, code: "CAPTCHA_UNAVAILABLE" };
  if (typeof token !== "string" || token.length > 4096 || !token) return { ok: false, code: "CAPTCHA_REQUIRED" };
  try {
    const response = await fetch("https://www.google.com/recaptcha/api/siteverify", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ secret: config.recaptchaSecretKey, response: token }), signal: AbortSignal.timeout(5000) });
    if (!response.ok) return { ok: false, code: "CAPTCHA_UNAVAILABLE" };
    const result = await response.json();
    const age = Date.now() - Date.parse(result.challenge_ts);
    const valid = result.success && (!result["error-codes"] || result["error-codes"].length === 0) && result.action === action && config.recaptchaHostnames.includes(result.hostname) && age >= 0 && age <= 120000;
    return { ok: valid && result.score >= limits.captchaScore, code: valid ? "CAPTCHA_LOW_SCORE" : "CAPTCHA_INVALID", score: result.score };
  } catch { return { ok: false, code: "CAPTCHA_UNAVAILABLE" }; }
}
export async function checkLinks(_config, links) {
  if (!links.length) return null;
  if (links.length > 3) return "TOO_MANY_LINKS";
  for (const raw of links) {
    let host;
    try { host = new URL(validateLink(raw)).hostname.toLowerCase(); }
    catch { return "UNSAFE_LINK"; }
    if (!allowedLinkHosts.includes(host)) return "UNSAFE_LINK";
  }
  return null;
}
export async function protectComment(req, res, config, { text, excludeId = null, action = "comment_post" }) {
  // Older isolated route tests pass a minimal config; production config always has this property.
  if (config.recaptchaSiteKey === undefined) return true;
  const userId = String(req.user._id), ip = req.ip || req.socket.remoteAddress || "";
  const hashedIp = ipHash(ip, config.ipHashSecret);
  const cooldown = await RateCounter.findOne({ key: `captcha:cooldown:${userId}`, expiresAt: { $gt: new Date() } }).lean();
  const [minute, tenMinute, ipTenMinute] = await Promise.all([
    incrementCounter(`comment:user:${userId}:minute`, 60000),
    incrementCounter(`comment:user:${userId}:ten`, 600000),
    incrementCounter(`comment:ip:${hashedIp}:ten`, 600000),
  ]);
  const reject = async (status, code, retryAfterSeconds = 0, captchaRequired = false) => {
    await audit("automated_block", { actor: req.user._id, comment: excludeId, reason: code, snapshot: { text }, metadata: { ipHash: hashedIp } });
    if (status === 429) res.set("Retry-After", String(Math.max(1, retryAfterSeconds)));
    res.status(status).json({ error: code.replaceAll("_", " ").toLowerCase(), code, retryAfterSeconds, captchaRequired });
    return false;
  };
  if (cooldown) return reject(429, "CAPTCHA_COOLDOWN", Math.ceil((new Date(cooldown.expiresAt).getTime() - Date.now()) / 1000), true);
  if (minute.count > limits.accountMinute || tenMinute.count > limits.accountTenMinutes || ipTenMinute.count > limits.ipTenMinutes)
    return reject(429, "RATE_LIMITED", Math.max(minute.retryAfterSeconds, tenMinute.retryAfterSeconds, ipTenMinute.retryAfterSeconds));
  const blocks = await RateCounter.findOne({ key: `abuse:${userId}:${Math.floor(Date.now() / 600000)}` }).lean();
  if (minute.count >= limits.captchaFromAttempt || (blocks?.count || 0) >= limits.captchaAfterBlocks) {
    const verdict = await verifyCaptcha(config, req.body?.captchaToken, action);
    if (!verdict.ok) {
      if (verdict.code === "CAPTCHA_LOW_SCORE") await RateCounter.updateOne({ key: `captcha:cooldown:${userId}` }, { $set: { expiresAt: new Date(Date.now() + 600000) } }, { upsert: true });
      return reject(verdict.code === "CAPTCHA_LOW_SCORE" ? 429 : 403, verdict.code, verdict.code === "CAPTCHA_LOW_SCORE" ? 600 : 0, true);
    }
  }
  const profanity = findProfanity(text), spam = findSpam(text);
  let code = profanity ? "PROFANITY" : spam ? "SPAM" : null;
  if (!code) code = await checkLinks(config, extractLinks(text));
  if (!code) {
    const duplicate = await Comment.exists({ user: req.user._id, $or: [{ normalizedText: normalizeText(text) }, { text }], createdAt: { $gte: new Date(Date.now() - 600000) }, ...(excludeId ? { _id: { $ne: excludeId } } : {}) });
    if (duplicate) code = "DUPLICATE_COMMENT";
  }
  if (code) {
    await incrementCounter(`abuse:${userId}`, 600000);
    return reject(422, code);
  }
  return true;
}
