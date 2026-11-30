import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import session from "express-session";
import mongoose from "mongoose";
import { createAuthRouter } from "../routes/auth.js";
import OtpChallenge from "../model/otp-challenge.js";
import LoginRecord from "../model/login-record.js";
import { otpHash } from "../services/login-security.js";

test("OTP verification locks a challenge after three incorrect attempts", async () => {
  const challengeId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const loginRecordId = new mongoose.Types.ObjectId();
  const secret = "o".repeat(48);
  const state = {
    _id: challengeId, user: userId, codeHash: otpHash(challengeId, "123456", secret), attempts: 0,
    maxAttempts: 3, expiresAt: new Date(Date.now() + 600000), consumedAt: null, lockedAt: null,
  };
  const failures = [];
  const originals = { findOneAndUpdate: OtpChallenge.findOneAndUpdate, findById: OtpChallenge.findById, updateOne: LoginRecord.updateOne };
  OtpChallenge.findOneAndUpdate = async (query, update) => {
    if (query.codeHash) return query.codeHash === state.codeHash ? { ...state, consumedAt: new Date() } : null;
    if (query.attempts !== state.attempts || state.lockedAt) return null;
    state.attempts += update.$inc?.attempts || 0;
    if (update.$set?.lockedAt) state.lockedAt = update.$set.lockedAt;
    return { ...state };
  };
  OtpChallenge.findById = async () => ({ ...state });
  LoginRecord.updateOne = async (query, update) => { failures.push({ query, update }); return { modifiedCount: 1 }; };

  const app = express();
  app.locals.sessionSecret = "s".repeat(48);
  app.use(express.json());
  app.use(session({ secret: "s".repeat(48), resave: false, saveUninitialized: true }));
  app.use((req, res, next) => {
    req.isAuthenticated = () => false;
    req.session.pendingAuth = { challengeId: String(challengeId), userId: String(userId), loginRecordId: String(loginRecordId) };
    next();
  });
  app.use("/auth", createAuthRouter({
    config: { frontendOrigin: "http://localhost:3000", backendOrigin: "http://localhost:5000", frontendUrl: "http://localhost:3000/", otpSecret: secret },
    cookie: { httpOnly: true, sameSite: "lax", path: "/" }, createOAuthClient: () => ({}),
  }));
  const server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  const url = `http://127.0.0.1:${server.address().port}/auth/otp/verify`;
  try {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const response = await fetch(url, { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ code: "000000" }) });
      assert.equal(response.status, attempt === 3 ? 429 : 400);
      const payload = await response.json();
      assert.equal(payload.attemptsRemaining, 3 - attempt);
    }
    const blocked = await fetch(url, { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify({ code: "000000" }) });
    assert.equal(blocked.status, 429);
    assert.equal(state.attempts, 3);
    assert.equal(failures.length, 3);
    assert.equal(failures[2].update.$set.status, "otp_locked");
    assert.equal(failures.every(item => item.update.$push.otpFailures.ipAddress === "127.0.0.1"), true);
  } finally {
    OtpChallenge.findOneAndUpdate = originals.findOneAndUpdate;
    OtpChallenge.findById = originals.findById;
    LoginRecord.updateOne = originals.updateOne;
    await new Promise(resolve => server.close(resolve));
  }
});
