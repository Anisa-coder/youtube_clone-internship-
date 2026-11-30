import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { Server } from "socket.io";
import AuthSession from "../model/auth-session.js";

const roomIdPattern = /^[a-f0-9]{24}$/;
const joinLifetime = 120_000;
const turnLifetime = 3600;
const idleLifetime = 10 * 60_000;
const maxLifetime = 8 * 60 * 60_000;
const maxFileSize = 512 * 1024;

function sessionBinding(secret, sessionId) {
  return createHmac("sha256", secret).update("meeting-session:" + sessionId).digest("base64url");
}

function signJoin(secret, claims) {
  const body = Buffer.from(JSON.stringify({ ...claims, exp: Date.now() + joinLifetime })).toString("base64url");
  return body + "." + createHmac("sha256", secret).update("meeting-join:" + body).digest("base64url");
}

function verifyJoin(secret, token, expected) {
  if (typeof token !== "string" || token.length > 2048) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [body, signature] = parts;
  const mac = createHmac("sha256", secret).update("meeting-join:" + body).digest("base64url");
  if (signature.length !== mac.length || !/^[\w-]+$/.test(signature) || !timingSafeEqual(Buffer.from(signature), Buffer.from(mac))) return false;
  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString());
    return claims.exp > Date.now() && Object.entries(expected).every(([key, value]) => claims[key] === value);
  } catch {
    return false;
  }
}

function iceConfig(config, userId) {
  const iceServers = (config.meetingStunUrls || []).map(url => ({ urls: url }));
  const expiresAt = Date.now() + turnLifetime * 1000;
  if (config.meetingTurnUrls?.length) {
    const username = `${Math.floor(expiresAt / 1000)}:${userId}:${randomUUID()}`;
    iceServers.push({
      urls: config.meetingTurnUrls, username,
      credential: createHmac("sha1", config.meetingTurnSecret).update(username).digest("base64"),
    });
  }
  return { iceServers, expiresAt };
}

export function createMeetings(config) {
  const router = Router();
  const rooms = new Map();
  const capacity = config.meetingCapacity || 6;
  const originAllowed = origin => origin === config.frontendOrigin || origin === config.backendOrigin;
  const failure = error => ({ ok: false, error });
  const success = { ok: true };

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!req.isAuthenticated()) return res.status(401).json({ error: "Sign in to use meetings." });
    if (!originAllowed(req.get("origin"))) return res.status(403).json({ error: "Invalid request origin." });
    next();
  });

  router.post("/", (req, res) => {
    const owner = String(req.user._id);
    if (rooms.size >= 200 || [...rooms.values()].filter(room => room.owner === owner).length >= 3) {
      return res.status(429).json({ error: "Meeting creation limit reached. End an existing meeting or try again later." });
    }
    const id = randomBytes(12).toString("hex");
    const now = Date.now();
    rooms.set(id, {
      id, owner, capacity: req.body?.kind === "direct" ? 2 : capacity, createdAt: now, startedAt: null,
      emptySince: now, locked: false, recording: false, members: new Map(), present: new Map(), chat: [],
    });
    res.status(201).json({ id });
  });

  function accessError(room, userId) {
    if (!room) return "Meeting not found or already ended.";
    if (room.members.get(userId)?.removed) return "You were removed from this meeting.";
    if (room.locked && userId !== room.owner && !room.members.has(userId)) return "This meeting is locked.";
    if (!room.present.has(userId) && room.present.size >= room.capacity) return "This meeting is full.";
    if (!room.members.has(userId) && userId !== room.owner && room.members.size >= 200) return "Meeting attendance limit reached.";
    return null;
  }

  router.post("/:id/token", (req, res) => {
    const room = rooms.get(req.params.id);
    const userId = String(req.user._id);
    const error = accessError(room, userId);
    if (error) return res.status(room ? 403 : 404).json({ error });
    res.json({
      token: signJoin(config.sessionSecret, { room: room.id, userId, session: sessionBinding(config.sessionSecret, req.sessionID) }),
      ...iceConfig(config, userId),
    });
  });

  router.post("/:id/ice", (req, res) => {
    const userId = String(req.user._id);
    const participant = rooms.get(req.params.id)?.present.get(userId);
    if (participant?.session !== req.sessionID) return res.status(403).json({ error: "Join the meeting first." });
    res.json(iceConfig(config, userId));
  });

  function attach(server, middleware) {
    const io = new Server(server, {
      cors: { origin: config.frontendOrigin, credentials: true },
      allowRequest: (req, done) => done(null, !req.headers.origin || originAllowed(req.headers.origin)),
      maxHttpBufferSize: 750 * 1024,
    });
    for (const use of middleware) {
      io.engine.use((req, res, next) => req._query.sid === undefined ? use(req, res, next) : next());
    }
    const meetings = io.of("/meetings");
    meetings.use((socket, next) => {
      if (!socket.request.isAuthenticated?.()) return next(new Error("Sign in to use meetings."));
      next();
    });

    const participantList = room => [...room.present.values()].map(({ session, userId, ...publicState }) => publicState);
    const snapshot = room => ({
      id: room.id, capacity: room.capacity, startedAt: room.startedAt, locked: room.locked,
      recording: room.recording, participants: participantList(room),
    });
    const publish = room => meetings.to(room.id).emit("room:state", snapshot(room));
    const end = (room, message) => {
      rooms.delete(room.id);
      meetings.to(room.id).emit("room:ended", message);
      meetings.in(room.id).disconnectSockets();
    };
    const sweep = setInterval(() => {
      const now = Date.now();
      for (const room of rooms.values()) {
        if (now - room.createdAt > maxLifetime || (room.emptySince !== null && now - room.emptySince > idleLifetime)) {
          end(room, "The meeting expired.");
        }
      }
    }, 30_000);
    sweep.unref();
    server.once("close", () => clearInterval(sweep));

    meetings.on("connection", socket => {
      const request = socket.request;
      const userId = String(request.user._id);
      const boundSession = sessionBinding(config.sessionSecret, request.sessionID);
      let room;
      let member;
      let windowStart = Date.now();
      let packets = 0;
      let lastFile = 0;
      const joinDeadline = setTimeout(() => { if (!member) socket.disconnect(); }, 10_000);
      const authCheck = setInterval(async () => {
        try {
          const verified = await AuthSession.exists({
            _id: request.user.$locals?.authSessionId, user: userId, revokedAt: null, expiresAt: { $gt: new Date() },
          });
          if (verified) return;
        } catch {
          // Fail closed when the session can no longer be verified.
        }
        socket.emit("room:ended", "Your sign-in session expired.");
        socket.disconnect();
      }, 60_000);
      authCheck.unref();

      const handle = (name, handler) => socket.on(name, (data, callback) => {
        const reply = typeof callback === "function" ? callback : () => {};
        const now = Date.now();
        if (now - windowStart > 10_000) { windowStart = now; packets = 0; }
        if (++packets > 300) { reply(failure("Too many meeting events.")); return; }
        if (name !== "room:join" && (!member || rooms.get(room.id) !== room || room.present.get(userId) !== member)) {
          reply(failure("Join the meeting first.")); return;
        }
        if (!data || typeof data !== "object") { reply(failure("Invalid meeting event.")); return; }
        reply(handler(data) ?? success);
      });
      const leave = () => {
        if (!member || room.present.get(userId) !== member) return;
        room.present.delete(userId);
        if (member.role === "host") room.recording = false;
        if (!room.present.size) room.emptySince = Date.now();
        socket.leave(room.id);
        publish(room);
        member = undefined;
      };
      const targetFor = id => [...room.present.values()].find(item => item.id === id);
      handle("room:join", ({ id, token }) => {
        if (member || typeof id !== "string" || !roomIdPattern.test(id) ||
            !verifyJoin(config.sessionSecret, token, { room: id, userId, session: boundSession })) {
          return failure("Join authorization expired or invalid.");
        }
        const nextRoom = rooms.get(id);
        const error = accessError(nextRoom, userId);
        if (error) return failure(error);
        room = nextRoom;
        const previous = room.present.get(userId);
        let profile = room.members.get(userId);
        if (!profile) {
          profile = { role: room.owner === userId ? "host" : "participant", canShare: true, canChat: true };
          room.members.set(userId, profile);
        }
        member = {
          id: socket.id, userId, session: request.sessionID, name: String(request.user.name || "Participant").slice(0, 100),
          ...profile, mic: false, camera: false, sharing: false, hand: false,
        };
        room.present.set(userId, member);
        if (previous) {
          if (previous.role === "host") room.recording = false;
          meetings.to(previous.id).emit("room:ended", "This meeting was opened in another tab or device.");
          meetings.sockets.get(previous.id)?.disconnect();
        }
        clearTimeout(joinDeadline);
        room.startedAt ??= Date.now();
        room.emptySince = null;
        socket.join(room.id);
        publish(room);
        return { ...success, state: snapshot(room), chat: room.chat };
      });
      handle("room:leave", leave);
      handle("rtc:signal", ({ to, description, candidate }) => {
        const target = targetFor(to);
        if (!target || target === member) return failure("Participant is no longer in the meeting.");
        if (description && (description.type === "offer" || description.type === "answer") &&
            typeof description.sdp === "string" && description.sdp.length <= 64_000) {
          meetings.to(target.id).emit("rtc:signal", { from: socket.id, description: { type: description.type, sdp: description.sdp } });
        } else if (candidate && typeof candidate.candidate === "string" && candidate.candidate.length <= 2048) {
          const { sdpMid, sdpMLineIndex, usernameFragment } = candidate;
          if ((sdpMid != null && (typeof sdpMid !== "string" || sdpMid.length > 64)) ||
              (sdpMLineIndex != null && (!Number.isInteger(sdpMLineIndex) || sdpMLineIndex < 0)) ||
              (usernameFragment != null && (typeof usernameFragment !== "string" || usernameFragment.length > 256))) return failure("Invalid ICE candidate.");
          meetings.to(target.id).emit("rtc:signal", { from: socket.id, candidate: { candidate: candidate.candidate, sdpMid, sdpMLineIndex, usernameFragment } });
        } else return failure("Invalid signaling payload.");
      });
      handle("participant:media", ({ mic, camera, sharing }) => {
        if ([mic, camera, sharing].some(value => typeof value !== "boolean")) return failure("Invalid media state.");
        if (sharing && !member.canShare) return failure("The host disabled screen sharing for you.");
        Object.assign(member, { mic, camera, sharing });
        publish(room);
      });
      handle("participant:hand", ({ raised }) => {
        if (typeof raised !== "boolean") return failure("Invalid hand state.");
        member.hand = raised;
        publish(room);
      });
      handle("chat:send", ({ text, file }) => {
        if (!member.canChat) return failure("The host disabled chat for you.");
        const message = { id: randomUUID(), name: member.name, at: Date.now() };
        if (file) {
          if (!Buffer.isBuffer(file.data) || !file.data.length || file.data.length > maxFileSize || typeof file.name !== "string" || !file.name.trim()) {
            return failure("Choose a file up to 512 KB.");
          }
          if (Date.now() - lastFile < 3000) return failure("Wait a moment before sharing another file.");
          lastFile = Date.now();
          message.file = { name: file.name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").slice(0, 120), data: file.data };
        } else {
          if (typeof text !== "string" || !text.trim() || text.length > 1000) return failure("Enter a message up to 1,000 characters.");
          message.text = text.trim();
          room.chat.push(message);
          if (room.chat.length > 50) room.chat.shift();
        }
        meetings.to(room.id).emit("chat:message", message);
      });
      handle("host:action", ({ action, to, value }) => {
        if (member.role === "participant") return failure("Host or co-host access is required.");
        if (action === "lock" && typeof value === "boolean") {
          room.locked = value;
        } else if (action === "recording" && member.role === "host" && typeof value === "boolean") {
          room.recording = value;
        } else if (action === "end" && member.role === "host") {
          end(room, "The host ended the meeting.");
          return;
        } else {
          const target = targetFor(to);
          if (!target || target === member || target.role === "host" || (member.role === "cohost" && target.role !== "participant")) {
            return failure("You cannot manage this participant.");
          }
          const profile = room.members.get(target.userId);
          if (action === "kick") {
            profile.removed = true;
            meetings.to(target.id).emit("room:ended", "You were removed from the meeting.");
            meetings.sockets.get(target.id)?.disconnect();
          } else if (action === "mute") {
            target.mic = false;
            meetings.to(target.id).emit("participant:muted");
          } else if (action === "cohost" && member.role === "host" && typeof value === "boolean") {
            profile.role = target.role = value ? "cohost" : "participant";
          } else if ((action === "share" || action === "chat") && typeof value === "boolean") {
            const field = action === "share" ? "canShare" : "canChat";
            profile[field] = target[field] = value;
            if (action === "share" && !value) target.sharing = false;
          } else return failure("Invalid host action.");
        }
        publish(room);
      });
      socket.on("disconnect", () => {
        clearTimeout(joinDeadline);
        clearInterval(authCheck);
        leave();
      });
    });
    return io;
  }

  return { router, attach };
}
