import { Router } from "express";
import { randomBytes, randomUUID } from "node:crypto";
import multer from "multer";
import path from "node:path";
import { mkdir, rm, writeFile } from "node:fs/promises";
import mongoose from "mongoose";
import User from "../model/user.js";
import LoginRecord from "../model/login-record.js";
import OtpChallenge from "../model/otp-challenge.js";
import TrustedDevice from "../model/trusted-device.js";
import AuthSession from "../model/auth-session.js";
import { refreshLocation, publicProfile } from "../services/location.js";
import { deviceName, generateOtp, loginContext, loginTheme, otpHash, publicAuthSession, publicLoginRecord, publicTrustedDevice, securityHash } from "../services/login-security.js";
import { sendLoginOtp } from "../services/otp-email.js";
import { deleteStored, putBuffer, sendStoredFile, storageKey } from "../services/storage.js";

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, callback) => callback(null, ["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)),
}).single("picture");

function avatarType(buffer) {
  if (buffer.length >= 3 && buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { mime: "image/jpeg", ext: ".jpg" };
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { mime: "image/png", ext: ".png" };
  if (buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return { mime: "image/webp", ext: ".webp" };
  return null;
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save(error => {
      if (error) return reject(error);
      resolve();
    });
  });
}

async function synchronizeSessionTheme(req, user) {
  const theme = user.theme === "dark" ? "dark" : "light";
  const updatedAt = user.themeUpdatedAt ? new Date(user.themeUpdatedAt).toISOString() : null;
  if (req.session.theme?.value === theme && req.session.theme?.updatedAt === updatedAt) return;
  req.session.theme = { value: theme, updatedAt };
  await saveSession(req);
}

function originAllowed(req, config) {
  const origin = req.get("origin");
  return origin === config.frontendOrigin || origin === config.backendOrigin;
}

function cookieValue(req, name) {
  const part = String(req.get("cookie") || "").split(";").map(value => value.trim()).find(value => value.startsWith(`${name}=`));
  if (!part) return "";
  try { return decodeURIComponent(part.slice(name.length + 1)); } catch { return ""; }
}

function logIn(req, user) {
  return new Promise((resolve, reject) => req.logIn(user, error => error ? reject(error) : resolve()));
}

function authSessionContext(record) {
  return {
    ipAddress: record.ipAddress, browser: record.browser, browserVersion: record.browserVersion,
    operatingSystem: record.operatingSystem, deviceType: record.deviceType, deviceModel: record.deviceModel,
    city: record.city, state: record.state, country: record.country,
  };
}

async function establishSession(req, user, loginRecord, context, trustedDevice = null) {
  const now = new Date();
  const authSession = await AuthSession.create({
    user: user._id, loginRecord: loginRecord._id, trustedDevice: trustedDevice?._id || null,
    sessionHash: securityHash(`${req.sessionID}:${randomUUID()}`, req.app.locals.sessionSecret),
    createdAt: now, lastSeenAt: now, expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000), ...authSessionContext(context),
  });
  user.$locals.authSessionId = authSession._id;
  try {
    await logIn(req, user);
    await AuthSession.updateOne({ _id: authSession._id }, { $set: { sessionHash: securityHash(req.sessionID, req.app.locals.sessionSecret) } });
    delete req.session.pendingAuth;
    req.session.loginRecordId = String(loginRecord._id);
    req.session.authSessionId = String(authSession._id);
    await synchronizeSessionTheme(req, user);
    return authSession;
  } catch (error) {
    await AuthSession.updateOne({ _id: authSession._id }, { $set: { revokedAt: new Date(), revokedReason: "login_failed" } });
    throw error;
  }
}

function maskedEmail(email) {
  const [local, domain = ""] = String(email).split("@");
  return `${local.slice(0, 2)}${"*".repeat(Math.max(1, local.length - 2))}@${domain}`;
}

export function createAuthRouter({ config, cookie, createOAuthClient }) {
  const router = Router();

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  router.get("/google", async (req, res) => {
    const google = createOAuthClient();
    const { codeVerifier, codeChallenge } = await google.generateCodeVerifierAsync();
    const state = randomBytes(32).toString("hex");
    const nonce = randomBytes(32).toString("hex");

    const meeting = req.query.meeting;
    const returnPath = meeting === "lobby" ? "/" :
      typeof meeting === "string" && /^[a-f0-9]{24}$/.test(meeting) ? `/meetings/${meeting}` : null;
    req.session.oauth = { state, nonce, codeVerifier, createdAt: Date.now(), returnPath };
    await saveSession(req);

    const url = google.generateAuthUrl({
      scope: ["openid", "email", "profile"],
      state,
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });
    res.redirect(url);
  });

  router.get("/google/callback", async (req, res, next) => {
    const pending = req.session.oauth;
    delete req.session.oauth;
    await saveSession(req);

    if (!pending || req.query.state !== pending.state || Date.now() - pending.createdAt > 600000) {
      return res.status(400).json({ error: "Invalid or expired sign-in attempt. Start again." });
    }
    if (req.query.error) {
      return res.status(400).json({ error: "Google sign-in was cancelled or denied." });
    }
    if (typeof req.query.code !== "string" || !req.query.code) {
      return res.status(400).json({ error: "Missing authorization code." });
    }

    let profile;
    try {
      const google = createOAuthClient();
      const { tokens } = await google.getToken({
        code: req.query.code,
        codeVerifier: pending.codeVerifier,
        redirect_uri: config.redirectUri,
      });
      if (!tokens.id_token) throw new Error("Missing ID token");

      const ticket = await google.verifyIdToken({
        idToken: tokens.id_token,
        audience: config.clientId,
      });
      profile = ticket.getPayload();
      if (!profile?.sub || !profile.email || profile.email_verified !== true || profile.nonce !== pending.nonce) {
        throw new Error("Invalid Google identity");
      }
    } catch {
      return res.status(401).json({ error: "Google identity could not be verified. Start again." });
    }

    const newId = new mongoose.Types.ObjectId();
    let user = await User.findOneAndUpdate(
      { googleId: profile.sub },
      {
        $set: {
          email: profile.email,
          name: profile.name || "",
          googlePicture: profile.picture || "",
        },
        $setOnInsert: { _id: newId, username: `user_${newId}`, picture: profile.picture || "" },
      },
      { upsert: true, returnDocument: "after", runValidators: true },
    );
    const loggedInAt = new Date();
    if (!user.themeCustomized) {
      user = await User.findOneAndUpdate(
        { _id: user._id, themeCustomized: { $ne: true } },
        { $set: { theme: loginTheme(loggedInAt), themeUpdatedAt: loggedInAt } },
        { returnDocument: "after", runValidators: true },
      ) || user;
    }
    try {
      const context = await loginContext(req, config);
      const theme = user.theme === "dark" ? "dark" : "light";
      const trustedToken = cookieValue(req, "trusted_device");
      const trustedDevice = trustedToken ? await TrustedDevice.findOne({
        user: user._id, tokenHash: securityHash(trustedToken, config.otpSecret), userAgentHash: context.userAgentHash,
        revokedAt: null, expiresAt: { $gt: loggedInAt },
      }) : null;
      const loginRecord = await LoginRecord.create({
        user: user._id, loggedInAt, status: trustedDevice ? "trusted_device" : "otp_pending",
        verifiedAt: trustedDevice ? loggedInAt : null, trustedDeviceUsed: Boolean(trustedDevice), theme,
        themeSource: user.themeCustomized ? "user_preference" : "login_time", ...context,
      });

      if (trustedDevice) {
        await TrustedDevice.updateOne({ _id: trustedDevice._id }, { $set: { lastUsedAt: loggedInAt, lastUsedIp: context.ipAddress } });
        await establishSession(req, user, loginRecord, context, trustedDevice);
        return res.redirect(pending.returnPath ? new URL(pending.returnPath, config.frontendUrl).href : config.frontendUrl);
      }

      const recentChallenges = await OtpChallenge.countDocuments({ user: user._id, createdAt: { $gte: new Date(Date.now() - 60 * 60 * 1000) } });
      if (recentChallenges >= 5) {
        await LoginRecord.updateOne({ _id: loginRecord._id }, { $set: { status: "rate_limited" } });
        return res.status(429).json({ error: "Too many verification requests. Try again later." });
      }

      const challengeId = new mongoose.Types.ObjectId();
      const code = generateOtp();
      const challenge = await OtpChallenge.create({
        _id: challengeId, user: user._id, loginRecord: loginRecord._id,
        codeHash: otpHash(challengeId, code, config.otpSecret),
        expiresAt: new Date(loggedInAt.getTime() + config.otpTtlMinutes * 60 * 1000),
      });
      req.session.pendingAuth = { challengeId: String(challenge._id), userId: String(user._id), loginRecordId: String(loginRecord._id), returnPath: pending.returnPath };
      await saveSession(req);
      try {
        const emailId = await sendLoginOtp(config, { challenge, user, code, context });
        await OtpChallenge.updateOne({ _id: challenge._id }, { $set: { emailStatus: "sent", emailId, sentAt: new Date(), emailError: "" } });
      } catch (emailError) {
        await Promise.all([
          OtpChallenge.updateOne({ _id: challenge._id }, { $set: { emailStatus: "failed", emailError: emailError.message } }),
          LoginRecord.updateOne({ _id: loginRecord._id }, { $set: { status: "email_failed" } }),
        ]);
      }
      return res.redirect(new URL("/login/verify", config.frontendUrl).href);
    } catch (error) { return next(error); }
  });

  router.get("/me", async (req, res) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: req.session.pendingAuth ? "Email verification required" : "Not authenticated", code: req.session.pendingAuth ? "OTP_REQUIRED" : "" });
    const user = await refreshLocation(req, config);
    await synchronizeSessionTheme(req, user);
    res.json({ user: publicProfile(user, config) });
  });

  router.get("/otp/status", async (req, res) => {
    const pending = req.session.pendingAuth;
    if (!pending) return res.status(404).json({ error: "No login verification is pending" });
    const [challenge, user] = await Promise.all([OtpChallenge.findById(pending.challengeId).lean(), User.findById(pending.userId).select("email").lean()]);
    if (!challenge || !user) return res.status(404).json({ error: "Login verification is no longer available" });
    res.json({
      email: maskedEmail(user.email), expiresAt: challenge.expiresAt, attemptsRemaining: Math.max(0, challenge.maxAttempts - challenge.attempts),
      locked: Boolean(challenge.lockedAt) || challenge.attempts >= challenge.maxAttempts,
      emailStatus: challenge.emailStatus, canResendAt: challenge.sentAt ? new Date(challenge.sentAt).getTime() + 60000 : Date.now(),
    });
  });

  router.post("/otp/resend", async (req, res) => {
    if (!originAllowed(req, config)) return res.status(403).json({ error: "Invalid request origin" });
    const pending = req.session.pendingAuth;
    if (!pending) return res.status(404).json({ error: "No login verification is pending" });
    const existing = await OtpChallenge.findById(pending.challengeId);
    if (!existing || existing.consumedAt || existing.lockedAt || existing.attempts >= existing.maxAttempts) return res.status(409).json({ error: "Start a new sign-in attempt" });
    if (existing.resendCount >= 5) return res.status(429).json({ error: "Too many verification emails. Start a new sign-in attempt." });
    if (existing.sentAt && Date.now() - new Date(existing.sentAt).getTime() < 60000) return res.status(429).json({ error: "Wait before requesting another code" });
    const [user, loginRecord] = await Promise.all([User.findById(pending.userId), LoginRecord.findById(pending.loginRecordId)]);
    if (!user || !loginRecord) return res.status(404).json({ error: "Login verification is no longer available" });
    const code = generateOtp();
    const challenge = await OtpChallenge.findOneAndUpdate(
      { _id: existing._id, consumedAt: null, lockedAt: null },
      { $set: { codeHash: otpHash(existing._id, code, config.otpSecret), attempts: 0, expiresAt: new Date(Date.now() + config.otpTtlMinutes * 60 * 1000), emailStatus: "pending", emailError: "" }, $inc: { resendCount: 1 } },
      { returnDocument: "after" },
    );
    if (!challenge) return res.status(409).json({ error: "Start a new sign-in attempt" });
    try {
      const emailId = await sendLoginOtp(config, { challenge, user, code, context: loginRecord });
      const sentAt = new Date();
      await Promise.all([
        OtpChallenge.updateOne({ _id: challenge._id }, { $set: { emailStatus: "sent", emailId, sentAt } }),
        LoginRecord.updateOne({ _id: loginRecord._id }, { $set: { status: "otp_pending", otpFailedAttempts: 0 } }),
      ]);
      return res.json({ expiresAt: challenge.expiresAt, attemptsRemaining: challenge.maxAttempts, emailStatus: "sent", canResendAt: sentAt.getTime() + 60000 });
    } catch (error) {
      await Promise.all([
        OtpChallenge.updateOne({ _id: challenge._id }, { $set: { emailStatus: "failed", emailError: error.message } }),
        LoginRecord.updateOne({ _id: loginRecord._id }, { $set: { status: "email_failed" } }),
      ]);
      return res.status(503).json({ error: "Verification email could not be sent" });
    }
  });

  router.post("/otp/verify", async (req, res) => {
    if (!originAllowed(req, config)) return res.status(403).json({ error: "Invalid request origin" });
    const pending = req.session.pendingAuth;
    if (!pending) return res.status(404).json({ error: "No login verification is pending" });
    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ error: "Enter the 6-digit verification code" });
    const now = new Date();
    const challenge = await OtpChallenge.findOneAndUpdate(
      { _id: pending.challengeId, user: pending.userId, codeHash: otpHash(pending.challengeId, code, config.otpSecret), consumedAt: null, lockedAt: null, attempts: { $lt: 3 }, expiresAt: { $gt: now } },
      { $set: { consumedAt: now } }, { returnDocument: "after" },
    );
    if (!challenge) {
      const existing = await OtpChallenge.findById(pending.challengeId);
      if (!existing || existing.consumedAt || new Date(existing.expiresAt) <= now) return res.status(410).json({ error: "Verification code expired. Start a new sign-in attempt." });
      if (existing.lockedAt || existing.attempts >= 3) return res.status(429).json({ error: "Too many failed attempts. Start a new sign-in attempt.", code: "OTP_LOCKED" });
      const nextAttempts = existing.attempts + 1;
      const failed = await OtpChallenge.findOneAndUpdate(
        { _id: existing._id, attempts: existing.attempts, consumedAt: null, lockedAt: null },
        { $inc: { attempts: 1 }, ...(nextAttempts >= 3 ? { $set: { lockedAt: now } } : {}) },
        { returnDocument: "after" },
      );
      const attempts = failed?.attempts ?? nextAttempts;
      const locked = attempts >= 3;
      await LoginRecord.updateOne(
        { _id: pending.loginRecordId },
        { $set: { otpFailedAttempts: attempts, ...(locked ? { status: "otp_locked" } : {}) }, $push: { otpFailures: { at: now, ipAddress: String(req.ip || req.socket.remoteAddress || "unknown").replace(/^::ffff:/, "") } } },
      );
      return res.status(locked ? 429 : 400).json({ error: locked ? "Too many failed attempts. Start a new sign-in attempt." : "Incorrect verification code", code: locked ? "OTP_LOCKED" : "OTP_INVALID", attemptsRemaining: Math.max(0, 3 - attempts) });
    }

    const [user, loginRecord] = await Promise.all([User.findById(pending.userId), LoginRecord.findById(pending.loginRecordId)]);
    if (!user || !loginRecord) return res.status(404).json({ error: "Login verification is no longer available" });
    let trustedDevice = null;
    if (req.body?.trustDevice === true) {
      const token = randomBytes(32).toString("base64url");
      const expiresAt = new Date(now.getTime() + config.trustedDeviceDays * 24 * 60 * 60 * 1000);
      trustedDevice = await TrustedDevice.create({
        user: user._id, tokenHash: securityHash(token, config.otpSecret), userAgentHash: securityHash(loginRecord.userAgent, config.sessionSecret),
        name: deviceName(loginRecord), browser: loginRecord.browser, browserVersion: loginRecord.browserVersion,
        operatingSystem: loginRecord.operatingSystem, operatingSystemVersion: loginRecord.operatingSystemVersion,
        deviceType: loginRecord.deviceType, deviceVendor: loginRecord.deviceVendor, deviceModel: loginRecord.deviceModel,
        createdFromIp: loginRecord.ipAddress, lastUsedIp: loginRecord.ipAddress, lastUsedAt: now, expiresAt,
      });
      res.cookie("trusted_device", token, { ...cookie, maxAge: config.trustedDeviceDays * 24 * 60 * 60 * 1000 });
    }
    loginRecord.status = "verified";
    loginRecord.verifiedAt = now;
    loginRecord.otpFailedAttempts = challenge.attempts;
    await loginRecord.save();
    await establishSession(req, user, loginRecord, loginRecord, trustedDevice);
    const redirectTo = pending.returnPath ? new URL(pending.returnPath, config.frontendUrl).href : config.frontendUrl;
    res.json({ user: publicProfile(user, config), redirectTo });
  });

  router.get("/login-history", async (req, res) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: "Not authenticated" });
    const records = await LoginRecord.find({ user: req.user._id }).sort({ loggedInAt: -1, _id: -1 }).limit(20).lean();
    res.json({ items: records.map(publicLoginRecord) });
  });

  router.get("/security", async (req, res) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: "Not authenticated" });
    const now = new Date();
    const [loginRecords, trustedDevices, sessions] = await Promise.all([
      LoginRecord.find({ user: req.user._id }).sort({ loggedInAt: -1, _id: -1 }).limit(50).lean(),
      TrustedDevice.find({ user: req.user._id, revokedAt: null, expiresAt: { $gt: now } }).sort({ lastUsedAt: -1 }).lean(),
      AuthSession.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(20).lean(),
    ]);
    res.json({
      loginHistory: loginRecords.map(publicLoginRecord), trustedDevices: trustedDevices.map(publicTrustedDevice),
      sessions: sessions.map(session => publicAuthSession(session, req.user.$locals?.authSessionId)),
      trustedDeviceDays: config.trustedDeviceDays,
    });
  });

  router.delete("/security/trusted-devices/:id", async (req, res) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: "Not authenticated" });
    if (!originAllowed(req, config)) return res.status(403).json({ error: "Invalid request origin" });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid trusted device" });
    const revoked = await TrustedDevice.findOneAndUpdate({ _id: req.params.id, user: req.user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
    if (!revoked) return res.status(404).json({ error: "Trusted device not found" });
    const token = cookieValue(req, "trusted_device");
    if (token && revoked.tokenHash === securityHash(token, config.otpSecret)) res.clearCookie("trusted_device", cookie);
    res.sendStatus(204);
  });

  router.delete("/security/sessions/:id", async (req, res, next) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: "Not authenticated" });
    if (!originAllowed(req, config)) return res.status(403).json({ error: "Invalid request origin" });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid session" });
    const currentId = String(req.user.$locals?.authSessionId || "");
    const revoked = await AuthSession.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: String(req.params.id) === currentId ? "signed_out" : "revoked_by_user" } },
    );
    if (!revoked) return res.status(404).json({ error: "Session not found" });
    if (String(req.params.id) !== currentId) return res.sendStatus(204);
    req.logOut(error => {
      if (error) return next(error);
      req.session.destroy(error => {
        if (error) return next(error);
        res.clearCookie("sid", cookie).sendStatus(204);
      });
    });
  });

  router.post("/security/sessions/revoke-others", async (req, res) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: "Not authenticated" });
    if (!originAllowed(req, config)) return res.status(403).json({ error: "Invalid request origin" });
    const currentId = req.user.$locals?.authSessionId;
    const result = await AuthSession.updateMany(
      { user: req.user._id, _id: { $ne: currentId }, revokedAt: null, expiresAt: { $gt: new Date() } },
      { $set: { revokedAt: new Date(), revokedReason: "revoked_by_user" } },
    );
    res.json({ revoked: result.modifiedCount });
  });

  router.patch("/theme", async (req, res) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: "Not authenticated" });
    const origin = req.get("origin");
    if (origin !== config.frontendOrigin && origin !== config.backendOrigin) return res.status(403).json({ error: "Invalid request origin" });
    const theme = req.body?.theme;
    if (!["light", "dark"].includes(theme)) return res.status(400).json({ error: "Theme must be light or dark" });
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { theme, themeCustomized: true, themeUpdatedAt: new Date() } },
      { returnDocument: "after", runValidators: true },
    );
    if (!user) return res.status(404).json({ error: "User not found" });
    await synchronizeSessionTheme(req, user);
    res.json({ user: publicProfile(user, config) });
  });

  router.patch("/language", async (req, res) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: "Not authenticated" });
    const origin = req.get("origin");
    if (origin !== config.frontendOrigin && origin !== config.backendOrigin) return res.status(403).json({ error: "Invalid request origin" });
    const language = req.body?.language;
    if (typeof language !== "string" || !/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(language)) return res.status(400).json({ error: "Invalid language" });
    const user = await User.findByIdAndUpdate(req.user._id, { $set: { preferredLanguage: language } }, { new: true });
    res.json({ user: publicProfile(user, config) });
  });

  router.patch("/privacy", async (req, res) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: "Not authenticated" });
    const origin = req.get("origin");
    if (origin !== config.frontendOrigin && origin !== config.backendOrigin) return res.status(403).json({ error: "Invalid request origin" });
    if (typeof req.body?.displayCountry !== "boolean") return res.status(400).json({ error: "displayCountry must be a boolean" });
    const user = await User.findByIdAndUpdate(req.user._id, { $set: { displayCountry: req.body.displayCountry } }, { returnDocument: "after" });
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({ user: publicProfile(user, config) });
  });

  router.patch("/username", async (req, res) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: "Not authenticated" });
    const origin = req.get("origin");
    if (origin !== config.frontendOrigin && origin !== config.backendOrigin) {
      return res.status(403).json({ error: "Invalid request origin" });
    }
    const username = typeof req.body?.username === "string" ? req.body.username.trim().replace(/^@/, "").toLowerCase() : "";
    if (!/^[a-z0-9_]{3,30}$/.test(username)) return res.status(400).json({ error: "Username must use 3–30 letters, numbers, or underscores" });
    try {
      const user = await User.findByIdAndUpdate(req.user._id, { username }, { new: true, runValidators: true });
      res.json({ user: publicProfile(user, config) });
    } catch (error) {
      if (error.code === 11000) return res.status(409).json({ error: "Username is already taken" });
      throw error;
    }
  });

  router.get("/avatar/:filename", (req, res, next) => {
    if (!/^[0-9a-f-]+\.(?:jpg|png|webp)$/i.test(req.params.filename)) return res.status(404).end();
    return sendStoredFile({ config, key: storageKey("avatars", req.params.filename), localPath: path.join(config.uploadDir, "avatars", req.params.filename), req, res, next, contentType: `image/${path.extname(req.params.filename).slice(1).replace("jpg", "jpeg")}`, cacheControl: "public, max-age=3600" });
  });

  router.patch("/picture", (req, res, next) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: "Not authenticated" });
    const origin = req.get("origin");
    if (origin !== config.frontendOrigin && origin !== config.backendOrigin) return res.status(403).json({ error: "Invalid request origin" });
    avatarUpload(req, res, async error => {
      if (error) return res.status(error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: "Choose a JPEG, PNG, or WebP image up to 5 MB" });
      if (!req.file) return res.status(400).json({ error: "Choose a profile picture" });
      const type = avatarType(req.file.buffer);
      if (!type || type.mime !== req.file.mimetype) return res.status(415).json({ error: "Unsupported profile picture" });
      try {
        const avatarDir = path.join(config.uploadDir, "avatars");
        await mkdir(avatarDir, { recursive: true });
        const filename = randomUUID() + type.ext;
        await writeFile(path.join(avatarDir, filename), req.file.buffer, { flag: "wx" });
        await putBuffer(config, storageKey("avatars", filename), req.file.buffer, type.mime);
        const previous = req.user.picture;
        const user = await User.findByIdAndUpdate(req.user._id, { $set: { picture: `/auth/avatar/${filename}` } }, { new: true });
        if (typeof previous === "string" && previous.startsWith("/auth/avatar/")) {
          const oldFilename = path.basename(previous);
          if (/^[0-9a-f-]+\.(?:jpg|png|webp)$/i.test(oldFilename)) await Promise.allSettled([rm(path.join(avatarDir, oldFilename), { force: true }), deleteStored(config, storageKey("avatars", oldFilename))]);
        }
        return res.json({ user: publicProfile(user, config) });
      } catch (cause) { return next(cause); }
    });
  });

  router.post("/logout", (req, res, next) => {
    const origin = req.get("origin");
    if (origin !== config.frontendOrigin && origin !== config.backendOrigin) {
      return res.status(403).json({ error: "Invalid request origin" });
    }

    const revoke = req.user?.$locals?.authSessionId
      ? AuthSession.updateOne({ _id: req.user.$locals.authSessionId, revokedAt: null }, { $set: { revokedAt: new Date(), revokedReason: "signed_out" } })
      : Promise.resolve();
    revoke.then(() => req.logOut(error => {
      if (error) return next(error);
      req.session.destroy(error => {
        if (error) return next(error);
        res.clearCookie("sid", cookie).sendStatus(204);
      });
    })).catch(next);
  });

  return router;
}

