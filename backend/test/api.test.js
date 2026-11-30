import test from "node:test";
import assert from "node:assert/strict";
import { copyFile, mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import { createApp } from "../app.js";
import { prepareUploads } from "../routes/api.js";
import Channel from "../model/channel.js";
import Video from "../model/video.js";
import Reaction from "../model/reaction.js";
import Comment from "../model/comment.js";
import WatchLater from "../model/watch-later.js";
import User from "../model/user.js";
import Download from "../model/download.js";
import DownloadQuota from "../model/download-quota.js";
import DownloadLock from "../model/download-lock.js";
import DownloadLog from "../model/download-log.js";
import MediaJob from "../model/media-job.js";
import BillingRecord from "../model/billing-record.js";
import Counter from "../model/counter.js";

const user1 = new mongoose.Types.ObjectId();
const user2 = new mongoose.Types.ObjectId();
const channelId = new mongoose.Types.ObjectId();
const videoId = new mongoose.Types.ObjectId();
const origin = "http://localhost:3000";
const users = { one: { _id: user1, name: "One", email: "one@example.com", username: "one_user", picture: "", googlePicture: "https://example.com/avatar.jpg" }, two: { _id: user2, name: "Two", email: "two@example.com", username: "two_user", picture: "" } };
const fakePassport = {
  initialize: () => (req, res, next) => {
    req.user = users[req.get("x-test-user")];
    req.isAuthenticated = () => Boolean(req.user);
    next();
  },
  session: () => (req, res, next) => next(),
};

function replace(model, method, implementation, restore) {
  const original = model[method];
  model[method] = implementation;
  restore.push(() => { model[method] = original; });
}

test("channel creation, uploads, playback, and user-owned interactions", async () => {
  const uploadDir = await mkdtemp(path.join(os.tmpdir(), "video-api-test-"));
  const restore = [];
  const config = {
    frontendOrigin: origin, backendOrigin: "http://localhost:5000", frontendUrl: `${origin}/`,
    production: false, sameSite: "lax", sessionSecret: "a".repeat(48),
    uploadDir, maxVideoBytes: 1024, maxThumbnailBytes: 256,
  };
  await prepareUploads(config);
  const app = createApp({ config, passport: fakePassport });
  const server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (route, options = {}) => fetch(`${base}${route}`, options);
  const write = (method, body, user = "one") => ({
    method, headers: { origin, "x-test-user": user, ...(body instanceof FormData ? {} : { "content-type": "application/json" }) },
    body: body instanceof FormData ? body : JSON.stringify(body),
  });
  try {
    assert.equal((await call("/health")).status, 200);
    assert.equal((await (await call("/auth/me", { headers: { "x-test-user": "one" } })).json()).user.picture, users.one.googlePicture);
    assert.equal((await call("/api/channels", { method: "POST", headers: { origin, "content-type": "application/json" }, body: '{}' })).status, 401);
    assert.equal((await call("/api/channels", { ...write("POST", { name: "Name", handle: "valid" }), headers: { "x-test-user": "one", "content-type": "application/json" } })).status, 403);
    assert.equal((await call("/api/videos/bad")).status, 400);

    let createdChannel;
    replace(Channel, "create", async input => {
      createdChannel = input;
      return { _id: channelId, ...input, createdAt: new Date() };
    }, restore);
    const channelResponse = await call("/api/channels", write("POST", { name: " My channel ", handle: "@My_Channel", description: " Hi " }));
    assert.equal(channelResponse.status, 201);
    assert.equal((await channelResponse.json()).channel.picture, users.one.googlePicture);
    assert.equal(createdChannel.handle, "my_channel");
    assert.equal(String(createdChannel.owner), String(user1));
    replace(Channel, "findOne", async query => query.owner.equals(user1) ? { _id: channelId, name: "My channel", handle: "my_channel", description: "", createdAt: new Date() } : null, restore);
    replace(users.one, "picture", "/auth/avatar/current-picture.png", restore);
    const channelWithPicture = await call("/api/channels/me", { headers: { "x-test-user": "one" } });
    assert.equal((await channelWithPicture.json()).channel.picture, users.one.picture);
    replace(Video, "create", async input => ({ _id: videoId, ...input, createdAt: new Date(), toObject() { return { _id: this._id, ...input, createdAt: this.createdAt }; } }), restore);
    replace(MediaJob, "create", async input => input, restore);
    let savedVideo;
    replace(Video, "findById", async () => savedVideo, restore);
    const makeForm = (badThumbnail = false) => {
      const form = new FormData();
      form.set("video", new Blob([Buffer.from("\0\0\0\x18ftypisom\0\0\0\0")], { type: "video/mp4" }), "video.mp4");
      form.set("thumbnail", new Blob([badThumbnail ? Buffer.from("bad") : Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])], { type: "image/png" }), "image.png");
      form.set("name", "Test video");
      return form;
    };
    assert.equal((await call("/api/videos", write("POST", makeForm(true)))).status, 415);
    assert.deepEqual(await readdir(path.join(uploadDir, "staging")), []);
    assert.equal((await call("/api/videos", write("POST", makeForm(), "two"))).status, 403);
    const uploadResponse = await call("/api/videos", write("POST", makeForm()));
    assert.equal(uploadResponse.status, 201);
    const payload = await uploadResponse.json();
    assert.equal(payload.video.name, "Test video");
    assert.equal(payload.video.channel.picture, users.one.picture);
    const files = await readdir(path.join(uploadDir, "videos"));
    assert.equal(files.length, 1);
    const mediaDir = path.join(uploadDir, "media", String(videoId), "480");
    await mkdir(mediaDir, { recursive: true });
    await copyFile(path.join(uploadDir, "videos", files[0]), path.join(mediaDir, "video.mp4"));
    savedVideo = { _id: videoId, name: "Test video", videoFile: files[0], videoMime: "video/mp4", accessLevel: "public", processingStatus: "ready", renditions: [{ quality: 480, downloadFile: `${videoId}/480/video.mp4`, playlistFile: `${videoId}/480/index.m3u8`, fileSize: (await stat(path.join(mediaDir, "video.mp4"))).size }] };
    const playback = await call(`/api/videos/${videoId}/stream`, { headers: { range: "bytes=0-3" } });
    assert.equal(playback.status, 410);

    replace(Video, "exists", async () => ({ _id: videoId }), restore);
    const reactions = new Map();
    replace(Reaction, "updateOne", async (query, update) => { reactions.set(String(query.user), update.$set.type); }, restore);
    replace(Reaction, "deleteOne", async query => { reactions.delete(String(query.user)); }, restore);
    assert.equal((await call(`/api/videos/${videoId}/reaction`, write("PUT", { type: "like" }))).status, 200);
    assert.equal((await call(`/api/videos/${videoId}/reaction`, write("PUT", { type: "dislike" }))).status, 200);
    assert.equal(reactions.get(String(user1)), "dislike");
    assert.equal((await call(`/api/videos/${videoId}/reaction`, { method: "DELETE", headers: { origin, "x-test-user": "one" } })).status, 204);
    assert.equal(reactions.size, 0);

    let commentOwner;
    replace(Comment, "create", async input => { commentOwner = input.user; return { _id: new mongoose.Types.ObjectId(), ...input, createdAt: new Date(), toObject() { return this; } }; }, restore);
    const commentResponse = await call(`/api/videos/${videoId}/comments`, write("POST", { text: " Hello " }, "two"));
    assert.equal(commentResponse.status, 201);
    assert.equal(String(commentOwner), String(user2));
    assert.equal((await commentResponse.json()).comment.text, "Hello");

    const saved = new Set();
    replace(WatchLater, "updateOne", async query => { saved.add(String(query.user)); }, restore);
    replace(WatchLater, "deleteOne", async query => { saved.delete(String(query.user)); }, restore);
    assert.equal((await call(`/api/me/watch-later/${videoId}`, { method: "PUT", headers: { origin, "x-test-user": "one" } })).status, 200);
    assert.equal((await call(`/api/me/watch-later/${videoId}`, { method: "PUT", headers: { origin, "x-test-user": "one" } })).status, 200);
    assert.deepEqual([...saved], [String(user1)]);
    assert.equal((await call(`/api/me/watch-later/${videoId}`, { method: "DELETE", headers: { origin, "x-test-user": "two" } })).status, 204);
    assert.deepEqual([...saved], [String(user1)]);

    replace(User, "findByIdAndUpdate", async (id, update) => ({ ...users.one, picture: update.$set.picture }), restore);
    const avatar = new FormData();
    avatar.set("picture", new Blob([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])], { type: "image/png" }), "avatar.png");
    const avatarResponse = await call("/auth/picture", write("PATCH", avatar));
    assert.equal(avatarResponse.status, 200);
    const avatarPayload = await avatarResponse.json();
    assert.match(avatarPayload.user.picture, /^\/auth\/avatar\/[0-9a-f-]+\.png$/);
    assert.equal((await readdir(path.join(uploadDir, "avatars"))).length, 1);

    const otherVideoId = new mongoose.Types.ObjectId();
    const downloadId = new mongoose.Types.ObjectId();
    let downloadRecord = null, downloadLock = null, quotaUsed = 0;
    const downloadLogs = [];
    const asQuery = value => ({ then: (resolve, reject) => Promise.resolve(value).then(resolve, reject), sort: () => Promise.resolve(value) });
    replace(Video, "findById", id => Promise.resolve({ ...savedVideo, _id: new mongoose.Types.ObjectId(id), name: "Test video", videoSize: 20 }), restore);
    replace(Download, "find", () => ({ limit: async () => [] }), restore);
    replace(Download, "findOne", query => {
      const sameVideo = downloadRecord && String(downloadRecord.video) === String(query.video);
      const value = query._id ? downloadRecord : query.status === "completed" ? (sameVideo && downloadRecord.status === "completed" ? downloadRecord : null) : sameVideo ? downloadRecord : null;
      return asQuery(value);
    }, restore);
    replace(Download, "create", async input => {
      downloadRecord = { _id: downloadId, ...input, quotaReserved: false, currentLog: null, toObject() { return { ...this }; } };
      return downloadRecord;
    }, restore);
    replace(Download, "findByIdAndUpdate", async (id, update) => {
      if (!downloadRecord || String(downloadRecord._id) !== String(id)) return null;
      Object.assign(downloadRecord, update.$set || {}); return downloadRecord;
    }, restore);
    replace(Download, "findOneAndUpdate", async (query, update) => {
      if (!downloadRecord || String(downloadRecord._id) !== String(query._id)) return null;
      if (query.status === "pending" && downloadRecord.status !== "pending") return null;
      Object.assign(downloadRecord, update.$set || {}); return downloadRecord;
    }, restore);
    replace(Download, "updateOne", async (query, update) => { if (downloadRecord && String(downloadRecord._id) === String(query._id)) Object.assign(downloadRecord, update.$set || {}); }, restore);
    replace(DownloadLock, "deleteOne", async query => {
      if (downloadLock && (query._id && String(query._id) === String(downloadLock._id) || query.download && String(query.download) === String(downloadLock.download) ||
          query.expiresAt?.$lte && downloadLock.expiresAt <= query.expiresAt.$lte)) downloadLock = null;
    }, restore);
    replace(DownloadLock, "create", async input => {
      if (downloadLock) throw Object.assign(new Error("duplicate"), { code: 11000 });
      downloadLock = { _id: new mongoose.Types.ObjectId(), ...input }; return downloadLock;
    }, restore);
    replace(DownloadLock, "updateOne", async (query, update) => { if (downloadLock) Object.assign(downloadLock, update.$set || {}); }, restore);
    replace(DownloadLock, "findOne", async query => downloadLock && String(downloadLock.download) === String(query.download) ? downloadLock : null, restore);
    replace(DownloadQuota, "updateOne", async () => {}, restore);
    replace(DownloadQuota, "findOne", async () => ({ used: quotaUsed }), restore);
    replace(DownloadQuota, "findOneAndUpdate", async query => {
      if (quotaUsed >= query.used.$lt) return null;
      quotaUsed += 1; return { used: quotaUsed };
    }, restore);
    replace(DownloadLog, "create", async input => {
      const log = { _id: new mongoose.Types.ObjectId(), ...input }; downloadLogs.push(log); return log;
    }, restore);
    replace(DownloadLog, "updateOne", async (query, update) => { const log = downloadLogs.find(item => String(item._id) === String(query._id)); if (log) Object.assign(log, update.$set || {}); }, restore);

    const authorization = await call(`/api/videos/${videoId}/downloads`, write("POST", {}));
    assert.equal(authorization.status, 201);
    assert.equal(quotaUsed, 1);
    assert.equal((await call(`/api/videos/${videoId}/downloads`, write("POST", {}))).status, 200);
    assert.equal(quotaUsed, 1);
    assert.equal((await call(`/api/videos/${otherVideoId}/downloads`, write("POST", {}))).status, 409);
    const authorizedPayload = await authorization.json();
    const fileResponse = await call(authorizedPayload.download.fileUrl, { headers: { "x-test-user": "one", "user-agent": "Mozilla/5.0 Chrome/120.0 Windows" } });
    assert.equal(fileResponse.status, 200);
    await fileResponse.arrayBuffer();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(downloadRecord.status, "completed");
    assert.equal((await call(`/api/videos/${videoId}/downloads`, write("POST", {}))).status, 409);
    assert.ok(downloadLogs.some(log => log.status === "completed" && log.browser === "Chrome"));
    assert.ok(downloadLogs.some(log => log.status === "blocked" && log.failureReason === "Concurrent download blocked"));
  } finally {
    restore.reverse().forEach(fn => fn());
    await new Promise(resolve => server.close(resolve));
    await rm(uploadDir, { recursive: true, force: true });
  }
});

test("mock subscription upgrades and scheduled downgrades persist billing details", async () => {
  const restore = [];
  const previousSubscription = users.one.subscription;
  const startsAt = new Date("2026-09-01T00:00:00.000Z");
  const expiresAt = new Date("2099-10-01T00:00:00.000Z");
  users.one.subscription = { tier: "bronze", status: "active", provider: "mock", startsAt, expiresAt, autoRenew: false };
  const billingInputs = [];
  replace(BillingRecord, "findOne", async () => null, restore);
  replace(BillingRecord, "create", async input => { billingInputs.push(input); return { _id: new mongoose.Types.ObjectId(), ...input }; }, restore);
  replace(Counter, "findOneAndUpdate", async () => ({ value: 1 }), restore);
  replace(User, "findOneAndUpdate", async (query, update, options) => {
    assert.equal(options.returnDocument, "after");
    return { ...users.one, subscription: { ...users.one.subscription, tier: update.$set["subscription.tier"] } };
  }, restore);
  replace(User, "findByIdAndUpdate", async (id, update, options) => {
    assert.equal(options.returnDocument, "after");
    return { ...users.one, subscription: { ...users.one.subscription, pendingTier: update.$set["subscription.pendingTier"] } };
  }, restore);
  const config = {
    frontendOrigin: origin, backendOrigin: "http://localhost:5000", frontendUrl: `${origin}/`,
    production: false, sameSite: "lax", sessionSecret: "a".repeat(48), mockCheckoutEnabled: true,
    adminEmails: [], uploadDir: os.tmpdir(),
  };
  const server = createApp({ config, passport: fakePassport }).listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/me/subscription/checkout`, {
      method: "POST",
      headers: { origin, "x-test-user": "one", "content-type": "application/json" },
      body: JSON.stringify({ tier: "silver", requestId: "12345678-1234-1234-1234-123456789abc" }),
    });
    assert.equal(response.status, 200);
    assert.equal(billingInputs[0].amountInPaise, 10000);
    assert.equal((await response.json()).amountDueInPaise, 10000);

    users.one.subscription = { tier: "gold", status: "active", provider: "mock", startsAt, expiresAt, autoRenew: false };
    const downgrade = await fetch(`http://127.0.0.1:${server.address().port}/api/me/subscription/checkout`, {
      method: "POST",
      headers: { origin, "x-test-user": "one", "content-type": "application/json" },
      body: JSON.stringify({ tier: "bronze", requestId: "abcdef12-1234-1234-1234-123456789abc" }),
    });
    assert.equal(downgrade.status, 200);
    assert.equal((await downgrade.json()).scheduled, true);
    assert.equal(billingInputs[1].kind, "downgrade");
    assert.equal(billingInputs[1].amountInPaise, 9900);
    assert.equal(billingInputs[1].status, "authorized");
  } finally {
    users.one.subscription = previousSubscription;
    restore.reverse().forEach(fn => fn());
    await new Promise(resolve => server.close(resolve));
  }
});
