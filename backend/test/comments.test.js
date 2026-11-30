import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createApp } from "../app.js";
import Comment from "../model/comment.js";
import CommentReaction from "../model/comment-reaction.js";
import Video from "../model/video.js";
import User from "../model/user.js";

const ownerId = new mongoose.Types.ObjectId();
const otherId = new mongoose.Types.ObjectId();
const videoId = new mongoose.Types.ObjectId();
const commentId = new mongoose.Types.ObjectId();
const mentionedId = new mongoose.Types.ObjectId();
const origin = "http://localhost:3000";
const users = {
  owner: { _id: ownerId, name: "Owner", username: "owner", picture: "" },
  other: { _id: otherId, name: "Other", username: "other", picture: "" },
};
const passport = {
  initialize: () => (req, res, next) => { req.user = users[req.get("x-user")]; req.isAuthenticated = () => Boolean(req.user); next(); },
  session: () => (req, res, next) => next(),
};

test("comments enforce ownership, deadline, replies, mentions, reactions, and sorting", async () => {
  const restore = [];
  const stub = (model, method, value) => {
    const original = model[method];
    model[method] = value;
    restore.push(() => { model[method] = original; });
  };
  const app = createApp({ config: {
    frontendOrigin: origin, backendOrigin: "http://localhost:5000", frontendUrl: `${origin}/`,
    production: false, sameSite: "lax", sessionSecret: "a".repeat(48), uploadDir: ".",
    maxVideoBytes: 1024, maxThumbnailBytes: 256,
  }, passport });
  const server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (url, options) => fetch(base + url, options);
  const write = (method, body, user = "owner") => ({
    method, headers: { origin, "x-user": user, "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const date = new Date();
  let current = { _id: commentId, user: ownerId, video: videoId, text: "Original", createdAt: date, parentComment: null, deletedAt: null, version: 0, history: [] };
  let sortOrder;
  let created;
  try {
    stub(Video, "exists", async () => ({ _id: videoId }));
    stub(Comment, "findById", async () => current);
    stub(Comment, "findOneAndUpdate", async (filter, update) => {
      if (filter.version !== current.version) return null;
      current = { ...current, ...update.$set, version: current.version + 1, history: [...current.history, update.$push.history] };
      return { ...current, toObject() { return current; } };
    });
    stub(Comment, "updateOne", async (filter, update) => {
      if (filter.version !== current.version) return { modifiedCount: 0 };
      current = { ...current, ...update.$set, version: current.version + 1, history: [...current.history, update.$push.history] };
      return { modifiedCount: 1 };
    });
    stub(Comment, "create", async input => {
      created = input;
      return { _id: new mongoose.Types.ObjectId(), ...input, createdAt: date, toObject() { return { _id: this._id, ...input, createdAt: date }; } };
    });
    stub(Comment, "countDocuments", async () => 1);
    stub(Comment, "aggregate", async pipeline => { sortOrder = pipeline.find(step => step.$sort)?.$sort; return []; });
    stub(CommentReaction, "updateOne", async () => ({ modifiedCount: 1 }));
    stub(CommentReaction, "deleteMany", async () => ({ deletedCount: 1 }));
    stub(CommentReaction, "deleteOne", async () => ({ deletedCount: 1 }));
    stub(Comment, "exists", async () => ({ _id: commentId }));
    stub(User, "find", () => ({ select: async () => [{ _id: mentionedId, username: "alex", name: "Alex" }] }));
    stub(User, "findByIdAndUpdate", async (id, update) => ({ ...users.owner, username: update.username }));

    const username = await call("/auth/username", write("PATCH", { username: "@new_owner" }));
    assert.equal(username.status, 200);
    assert.equal((await username.json()).user.username, "new_owner");

    assert.equal((await call(`/api/comments/${commentId}`, write("PATCH", { text: "Edited @alex", version: 0 }, "other"))).status, 403);
    const edit = await call(`/api/comments/${commentId}`, write("PATCH", { text: "Edited @alex", version: 0 }));
    assert.equal(edit.status, 200);
    assert.deepEqual((await edit.json()).comment.mentions, ["alex"]);
    assert.equal(current.history[0].text, "Original");
    assert.equal((await call(`/api/comments/${commentId}`, write("PATCH", { text: "Stale", version: 0 }))).status, 409);

    const reply = await call(`/api/comments/${commentId}/replies`, write("POST", { text: "Hi @alex" }));
    assert.equal(reply.status, 201);
    assert.equal(String(created.parentComment), String(commentId));
    assert.equal(String(created.mentions[0]), String(mentionedId));

    assert.equal((await call(`/api/comments/${commentId}/reaction`, write("PUT", { type: "like" }))).status, 200);
    assert.equal((await call(`/api/comments/${commentId}/reaction`, { method: "DELETE", headers: { origin, "x-user": "owner" } })).status, 204);

    assert.equal((await call(`/api/videos/${videoId}/comments?sort=most_liked`)).status, 200);
    assert.equal(sortOrder.likes, -1);
    assert.equal((await call(`/api/videos/${videoId}/comments?sort=most_relevant`)).status, 200);
    assert.equal(sortOrder.relevance, -1);
    assert.equal((await call(`/api/videos/${videoId}/comments?sort=unknown`)).status, 400);

    current = { ...current, createdAt: new Date(Date.now() - 16 * 60 * 1000) };
    assert.equal((await call(`/api/comments/${commentId}`, write("PATCH", { text: "Too late", version: 1 }))).status, 403);
    assert.equal((await call(`/api/comments/${commentId}`, write("DELETE", { version: 1 }))).status, 403);
    current = { ...current, createdAt: date };
    assert.equal((await call(`/api/comments/${commentId}`, write("DELETE", { version: 1 }))).status, 204);
    assert.ok(current.deletedAt);
    assert.equal(current.text, "");
    assert.equal(current.history[1].text, "Edited @alex");
  } finally {
    restore.reverse().forEach(fn => fn());
    await new Promise(resolve => server.close(resolve));
  }
});
