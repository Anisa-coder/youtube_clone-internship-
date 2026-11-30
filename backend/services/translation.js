import Comment from "../model/comment.js";
import CommentTranslation from "../model/comment-translation.js";
import { incrementCounter, audit } from "./protection.js";
import { limits } from "../config/moderation.js";
const pending = new Map();
export async function requestMachineTranslation(config, text, target) {
  if (!config.libreTranslateUrl) throw new Error("TRANSLATION_UNAVAILABLE");
  const response = await fetch(config.libreTranslateUrl + "/translate", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ q: text, source: "auto", target, format: "text" }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error("TRANSLATION_UNAVAILABLE");
  const entry = await response.json();
  if (typeof entry.translatedText !== "string" || !entry.translatedText.trim()) throw new Error("TRANSLATION_UNAVAILABLE");
  return entry;
}
export async function translateComment(config, user, commentId, target) {
  if (!/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(target)) return { error: "Invalid target language", status: 400 };
  const rate = await incrementCounter(`translation:${user._id}`, 60000);
  if (rate.count > limits.translationMinute) return { error: "Translation rate limited", status: 429, retryAfterSeconds: rate.retryAfterSeconds };
  const comment = await Comment.findById(commentId);
  if (!comment || comment.deletedAt || comment.moderationStatus === "hidden") return { error: "Comment unavailable", status: 404 };
  const filter = { comment: comment._id, version: comment.version, target };
  let saved = await CommentTranslation.findOne(filter);
  if (!saved) {
    const key = `${commentId}:${comment.version}:${target}`;
    if (!pending.has(key)) pending.set(key, (async () => {
      const entry = await requestMachineTranslation(config, comment.text, target);
      const current = await Comment.findById(commentId);
      if (!current || current.version !== comment.version || current.deletedAt || current.moderationStatus === "hidden") throw new Error("COMMENT_CHANGED");
      try { return await CommentTranslation.create({ ...filter, original: comment.text, machineText: entry.translatedText, provider: "libretranslate", detectedSource: entry.detectedLanguage?.language || "" }); }
      catch (error) { if (error.code !== 11000) throw error; return CommentTranslation.findOne(filter); }
    })().finally(() => pending.delete(key)));
    try { saved = await pending.get(key); }
    catch (error) {
      await audit("translation_failure", { actor: user._id, comment: comment._id, reason: error.message, metadata: { version: comment.version, target } });
      return { error: error.message === "COMMENT_CHANGED" ? "Comment changed" : "Translation unavailable", status: error.message === "COMMENT_CHANGED" ? 409 : 503 };
    }
  }
  const current = await Comment.findById(commentId);
  if (!current || current.version !== saved.version || current.deletedAt || current.moderationStatus === "hidden") return { error: "Comment changed", status: 409 };
  return { translation: { id: String(saved._id), text: saved.correction || saved.machineText || saved.googleText, original: saved.original, target: saved.target, detectedSource: saved.detectedSource, corrected: Boolean(saved.correction), version: saved.version } };
}
