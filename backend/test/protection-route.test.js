import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createApp } from "../app.js";
import Video from "../model/video.js";
import Comment from "../model/comment.js";
import RateCounter from "../model/rate-counter.js";
import AdminEvent from "../model/admin-event.js";
test("the comment route logs blocked attempts and requires CAPTCHA after repeated abuse", async () => {
  const userId = new mongoose.Types.ObjectId(), videoId = new mongoose.Types.ObjectId();
  const passport = { initialize: () => (req, res, next) => { req.user = { _id: userId }; req.isAuthenticated = () => true; next(); }, session: () => (req, res, next) => next() };
  const config = { frontendOrigin: "http://localhost:3000", backendOrigin: "http://localhost:5000", frontendUrl: "http://localhost:3000/", production: false, sameSite: "lax", sessionSecret: "x".repeat(48), uploadDir: ".", maxVideoBytes: 1024, maxThumbnailBytes: 256, recaptchaSiteKey: "", recaptchaSecretKey: "", ipHashSecret: "hash-secret", recaptchaHostnames: ["localhost"] };
  const restore = [], counts = new Map(), kinds = [];
  const stub = (model, method, implementation) => { const original = model[method]; model[method] = implementation; restore.push(() => { model[method] = original; }); };
  stub(Video, "exists", async () => true);
  stub(Comment, "create", async () => { throw new Error("Blocked comment should not be stored"); });
  stub(RateCounter, "findOneAndUpdate", async (filter) => { const count = (counts.get(filter.key) || 0) + 1; counts.set(filter.key, count); return { count }; });
  stub(RateCounter, "findOne", filter => ({ lean: async () => filter.key.startsWith("abuse:") && counts.get(filter.key) ? { count: counts.get(filter.key) } : null }));
  stub(AdminEvent, "updateOne", async (filter, update) => { kinds.push(update.$setOnInsert.reason); });
  const server = createApp({ config, passport }).listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/videos/${videoId}/comments`;
    const post = () => fetch(url, { method: "POST", headers: { origin: config.frontendOrigin, "content-type": "application/json" }, body: JSON.stringify({ text: "sh1t" }) });
    assert.equal((await post()).status, 422);
    assert.equal((await post()).status, 422);
    const third = await post();
    assert.equal(third.status, 403);
    assert.equal((await third.json()).code, "CAPTCHA_UNAVAILABLE");
    assert.deepEqual(kinds, ["PROFANITY", "PROFANITY", "CAPTCHA_UNAVAILABLE"]);
  } finally { restore.reverse().forEach(fn => fn()); await new Promise(resolve => server.close(resolve)); }
});
