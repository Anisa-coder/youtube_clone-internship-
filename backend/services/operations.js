import { createHash, randomUUID } from "node:crypto";
import ModerationOperation from "../model/moderation-operation.js";
import Comment from "../model/comment.js";
import CommentReport from "../model/comment-report.js";
import TranslationReport from "../model/translation-report.js";
import CommentTranslation from "../model/comment-translation.js";
import { audit } from "./protection.js";
export function operationId(actor, kind, requestId) {
  if (!requestId) return randomUUID();
  return createHash("sha256").update(`${actor}:${kind}:${requestId}`).digest("hex");
}
export async function beginOperation({ actor, kind, comment, requestId, payload }) {
  const id = operationId(actor, kind, requestId);
  const filter = { operationId: id };
  let operation;
  const before = await ModerationOperation.findOne(filter);
  try { operation = await ModerationOperation.findOneAndUpdate(filter, { $setOnInsert: { operationId: id, actor, kind, comment, payload } }, { upsert: true, returnDocument: "after" }); }
  catch (error) { if (error.code !== 11000) throw error; operation = await ModerationOperation.findOne(filter); }
  if (String(operation.actor) !== String(actor) || operation.kind !== kind || JSON.stringify(operation.payload) !== JSON.stringify(payload)) return { error: "Request ID already used for another action" };
  return { operation, existing: Boolean(before) };
}
export async function finishOperation(operation, auditKind, snapshot = null) {
  await audit(auditKind, { actor: operation.actor, comment: operation.comment, snapshot, operationId: operation.operationId });
  await ModerationOperation.updateOne({ _id: operation._id }, { $set: { state: "complete", updatedAt: new Date() } });
}
export async function recoverOperations() {
  const pending = await ModerationOperation.find({ state: { $in: ["pending", "applied"] } }).sort({ createdAt: 1 }).limit(200);
  for (const operation of pending) {
    try {
      if (operation.kind === "comment_created" || operation.kind === "reply_created") {
        const comment = await Comment.findOne({ _id: operation.comment, lastOperationId: operation.operationId });
        if (comment) await finishOperation(operation, operation.kind, operation.payload);
        else await ModerationOperation.updateOne({ _id: operation._id }, { $set: { state: "failed", updatedAt: new Date() } });
      } else if (["comment_edited", "comment_deleted"].includes(operation.kind)) {
        const comment = await Comment.findOne({ _id: operation.comment, "history.operationId": operation.operationId });
        if (comment) await finishOperation(operation, operation.kind, operation.payload);
        else await ModerationOperation.updateOne({ _id: operation._id }, { $set: { state: "failed", updatedAt: new Date() } });
      } else if (operation.kind === "comment_reported") {
        const report = await CommentReport.findById(operation.payload.reportId);
        if (report) await finishOperation(operation, operation.kind, operation.payload);
        else await ModerationOperation.updateOne({ _id: operation._id }, { $set: { state: "failed", updatedAt: new Date() } });
      } else if (operation.kind === "comment_restored") {
        const comment = await Comment.findOne({ _id: operation.comment, "moderationHistory.operationId": operation.operationId });
        if (comment) await finishOperation(operation, operation.kind);
        else await ModerationOperation.updateOne({ _id: operation._id }, { $set: { state: "failed", updatedAt: new Date() } });
      } else if (operation.kind === "report_reviewed") {
        const report = await CommentReport.findById(operation.payload.reportId);
        if (report?.status !== "pending" && report?.lastOperationId === operation.operationId) {
          if (report?.status === "hidden") await Comment.updateOne({ _id: report.comment, "moderationHistory.report": { $ne: report._id }, deletedAt: null }, { $set: { moderationStatus: "hidden" }, $push: { moderationHistory: { action: "hide", administrator: report.reviewedBy, report: report._id, at: report.reviewedAt } } });
          await finishOperation(operation, operation.kind, operation.payload);
        } else await ModerationOperation.updateOne({ _id: operation._id }, { $set: { state: "failed", updatedAt: new Date() } });
      } else if (operation.kind === "translation_reported") {
        const report = await TranslationReport.findById(operation.payload.reportId);
        if (report) await finishOperation(operation, operation.kind, operation.payload);
        else await ModerationOperation.updateOne({ _id: operation._id }, { $set: { state: "failed", updatedAt: new Date() } });
      } else if (operation.kind === "translation_reviewed") {
        const report = await TranslationReport.findById(operation.payload.reportId);
        if (report?.lastOperationId === operation.operationId) {
          if (operation.payload.action === "correct") await CommentTranslation.updateOne({ _id: operation.payload.translationId }, { $set: { correction: operation.payload.correction, correctedBy: operation.actor, correctedAt: report.reviewedAt } });
          await finishOperation(operation, operation.kind, operation.payload);
        } else await ModerationOperation.updateOne({ _id: operation._id }, { $set: { state: "failed", updatedAt: new Date() } });
      }
    } catch (error) { console.error("Operation recovery failed", operation.operationId, error); }
  }
}
