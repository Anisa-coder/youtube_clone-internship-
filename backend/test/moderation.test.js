import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createApp } from "../app.js";
import Comment from "../model/comment.js";
import CommentReport from "../model/comment-report.js";

test("reports are unique, admin-only, and reviewed without dislike-based deletion", async () => {
  const commentId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const reporterId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();
  const reportId = new mongoose.Types.ObjectId();
  const origin = "http://localhost:3000";
  const users = {
    owner: { _id: ownerId, email: "owner@example.com" },
    reporter: { _id: reporterId, email: "viewer@example.com" },
    admin: { _id: adminId, email: "ADMIN@example.com" },
  };
  const passport = {
    initialize: () => (req, res, next) => { req.user = users[req.get("x-user")]; req.isAuthenticated = () => Boolean(req.user); next(); },
    session: () => (req, res, next) => next(),
  };
  const app = createApp({ config: { frontendOrigin: origin, backendOrigin: "http://localhost:5000", frontendUrl: `${origin}/`,
    production: false, sameSite: "lax", sessionSecret: "a".repeat(48), uploadDir: ".", maxVideoBytes: 1024,
    maxThumbnailBytes: 256, adminEmails: ["admin@example.com"] }, passport });
  const server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (url, options) => fetch(base + url, options);
  const write = (user, method, body) => ({ method, headers: { origin, "x-user": user, "content-type": "application/json" }, body: JSON.stringify(body) });
  const restore = [];
  const stub = (model, method, replacement) => { const original = model[method]; model[method] = replacement; restore.push(() => { model[method] = original; }); };
  const comment = { _id: commentId, user: ownerId, text: "Bonjour 世界", deletedAt: null, moderationStatus: "visible", moderationHistory: [], history: [] };
  let report;
  try {
    stub(Comment, "findById", async () => comment);
    stub(Comment, "updateOne", async (filter, update) => {
      if (filter["moderationHistory.report"] && comment.moderationHistory.some(entry => String(entry.report) === String(reportId))) return { modifiedCount: 0 };
      comment.moderationStatus = update.$set.moderationStatus;
      comment.moderationHistory.push(update.$push.moderationHistory);
      return { modifiedCount: 1 };
    });
    stub(CommentReport, "findOne", async () => report || null);
    stub(CommentReport, "create", async input => { report = { _id: reportId, ...input, status: "pending", createdAt: new Date() }; return report; });
    stub(CommentReport, "findById", async () => report);
    stub(CommentReport, "findOneAndUpdate", async (filter, update) => { if (report.status !== "pending") return null; report = { ...report, ...update.$set }; return report; });
    stub(CommentReport, "find", () => ({ sort: () => ({ lean: async () => [report] }) }));
    stub(Comment, "findById", () => ({ lean: async () => comment, then: resolve => Promise.resolve(comment).then(resolve) }));

    assert.equal((await call(`/api/comments/${commentId}/reports`, write("owner", "POST", { reason: "spam" }))).status, 400);
    assert.equal((await call(`/api/comments/${commentId}/reports`, write("reporter", "POST", { reason: "unknown" }))).status, 400);
    const first = await call(`/api/comments/${commentId}/reports`, write("reporter", "POST", { reason: "harassment" }));
    assert.equal(first.status, 201);
    const duplicate = await call(`/api/comments/${commentId}/reports`, write("reporter", "POST", { reason: "spam" }));
    assert.equal(duplicate.status, 200);
    assert.equal((await duplicate.json()).report.reason, "harassment");
    assert.equal(comment.moderationStatus, "visible");
    assert.equal((await call(`/api/admin/reports`, { headers: { "x-user": "reporter" } })).status, 403);
    assert.equal((await call(`/api/admin/reports/${reportId}`, write("reporter", "PATCH", { action: "hide" }))).status, 403);
    assert.equal((await call(`/api/admin/reports/${reportId}`, write("admin", "PATCH", { action: "hide" }))).status, 200);
    assert.equal(comment.moderationStatus, "hidden");
    assert.equal(comment.moderationHistory[0].action, "hide");
    assert.equal(report.status, "hidden");
    assert.equal((await call(`/api/admin/reports/${reportId}`, write("admin", "PATCH", { action: "hide" }))).status, 200);
    assert.equal(comment.moderationHistory.length, 1);
    assert.equal((await call(`/api/admin/reports/${reportId}`, write("admin", "PATCH", { action: "dismiss" }))).status, 409);
    const history = await call(`/api/admin/comments/${commentId}/history`, { headers: { "x-user": "admin" } });
    assert.equal(history.status, 200);
    assert.equal((await history.json()).comment.text, "Bonjour 世界");
    assert.equal((await call(`/api/admin/comments/${commentId}/restore`, write("admin", "POST", {}))).status, 200);
    assert.equal(comment.moderationStatus, "visible");
  } finally {
    restore.reverse().forEach(fn => fn());
    await new Promise(resolve => server.close(resolve));
  }
});
