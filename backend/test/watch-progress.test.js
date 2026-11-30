import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createApp } from "../app.js";
import { SUBSCRIPTION_PLANS } from "../config/subscriptions.js";
import WatchProgress from "../model/watch-progress.js";
import Video from "../model/video.js";

test("playback heartbeat persists resume position and marks configured completion", async () => {
  const user = {
    _id: new mongoose.Types.ObjectId(), email: "viewer@example.com", name: "Viewer", username: "viewer",
    subscription: { tier: "gold", startsAt: new Date(), expiresAt: new Date(Date.now() + 86_400_000) },
  };
  const passport = {
    initialize: () => (req, _res, next) => { req.user = user; req.isAuthenticated = () => true; next(); },
    session: () => (_req, _res, next) => next(),
  };
  const config = {
    frontendOrigin: "http://localhost:3000", backendOrigin: "http://localhost:5000", frontendUrl: "http://localhost:3000/",
    production: false, sameSite: "lax", sessionSecret: "s".repeat(48), uploadDir: ".", maxVideoBytes: 1024, maxThumbnailBytes: 256,
    subscriptionPlans: SUBSCRIPTION_PLANS, watchCompletionPercent: 90,
  };
  const original = WatchProgress.findOneAndUpdate;
  const originalVideoExists = Video.exists;
  let savedUpdate;
  Video.exists = async () => ({ _id: new mongoose.Types.ObjectId() });
  WatchProgress.findOneAndUpdate = async (_filter, update) => {
    savedUpdate = update;
    return { ...update.$set, watchedPercent: update.$max.watchedPercent };
  };
  const server = createApp({ config, passport }).listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const response = await fetch(`${base}/api/videos/${new mongoose.Types.ObjectId()}/playback/heartbeat`, {
      method: "POST", headers: { origin: config.frontendOrigin, "content-type": "application/json" },
      body: JSON.stringify({ currentTime: 92, duration: 100 }),
    });
    assert.equal(response.status, 200);
    assert.equal(savedUpdate.$set.positionSeconds, 92);
    assert.equal(savedUpdate.$max.watchedPercent, 92);
    assert.equal(savedUpdate.$set.completed, true);
    assert.equal((await response.json()).progress.completed, true);

    const invalid = await fetch(`${base}/api/videos/${new mongoose.Types.ObjectId()}/playback/heartbeat`, {
      method: "POST", headers: { origin: config.frontendOrigin, "content-type": "application/json" },
      body: JSON.stringify({ currentTime: -1, duration: 0 }),
    });
    assert.equal(invalid.status, 400);
  } finally {
    WatchProgress.findOneAndUpdate = original;
    Video.exists = originalVideoExists;
    await new Promise(resolve => server.close(resolve));
  }
});
