import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { createApp } from "../app.js";
import User from "../model/user.js";

test("authenticated users can persist a validated theme preference", async () => {
  const user = { _id: new mongoose.Types.ObjectId(), email: "theme@example.com", name: "Theme User", username: "theme_user", subscription: {} };
  const passport = {
    initialize: () => (req, res, next) => { req.user = user; req.isAuthenticated = () => true; next(); },
    session: () => (req, res, next) => next(),
  };
  const config = {
    frontendOrigin: "http://localhost:3000", backendOrigin: "http://localhost:5000", frontendUrl: "http://localhost:3000/",
    production: false, sameSite: "lax", sessionSecret: "s".repeat(48), uploadDir: ".", maxVideoBytes: 1024, maxThumbnailBytes: 256,
  };
  const original = User.findByIdAndUpdate;
  let savedUpdate;
  User.findByIdAndUpdate = async (id, update) => {
    savedUpdate = update;
    return { ...user, ...update.$set };
  };
  const server = createApp({ config, passport }).listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const response = await fetch(`${base}/auth/theme`, {
      method: "PATCH", headers: { origin: config.frontendOrigin, "content-type": "application/json" }, body: JSON.stringify({ theme: "dark" }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).user.theme, "dark");
    assert.equal(savedUpdate.$set.themeCustomized, true);
    assert.equal(savedUpdate.$set.themeUpdatedAt instanceof Date, true);

    const invalid = await fetch(`${base}/auth/theme`, {
      method: "PATCH", headers: { origin: config.frontendOrigin, "content-type": "application/json" }, body: JSON.stringify({ theme: "system" }),
    });
    assert.equal(invalid.status, 400);
  } finally {
    User.findByIdAndUpdate = original;
    await new Promise(resolve => server.close(resolve));
  }
});
