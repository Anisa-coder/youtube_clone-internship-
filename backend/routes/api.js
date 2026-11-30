import { Router } from "express";
import multer from "multer";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import Channel from "../model/channel.js";
import Category from "../model/category.js";
import Video from "../model/video.js";
import Reaction from "../model/reaction.js";
import Comment from "../model/comment.js";
import CommentReaction from "../model/comment-reaction.js";
import CommentReport from "../model/comment-report.js";
import WatchLater from "../model/watch-later.js";
import User from "../model/user.js";
import AdminEvent from "../model/admin-event.js";
import CommentTranslation from "../model/comment-translation.js";
import TranslationReport from "../model/translation-report.js";
import ModerationOperation from "../model/moderation-operation.js";
import Download from "../model/download.js";
import DownloadQuota from "../model/download-quota.js";
import DownloadLock from "../model/download-lock.js";
import DownloadLog from "../model/download-log.js";
import BillingRecord from "../model/billing-record.js";
import UsageCounter from "../model/usage-counter.js";
import MediaJob from "../model/media-job.js";
import PlaybackSegment from "../model/playback-segment.js";
import WatchProgress from "../model/watch-progress.js";
import Course from "../model/course.js";
import Advertisement from "../model/advertisement.js";
import AdPlayback from "../model/ad-playback.js";
import { protectComment, audit, normalizeText } from "../services/protection.js";
import { translateComment } from "../services/translation.js";
import { beginOperation, finishOperation, operationId } from "../services/operations.js";
import { COMMENT_EDIT_WINDOW_MS, listComments, resolveMentions, serializeComment } from "../services/comments.js";
import { BILLING_INTERVALS, FREE_PREMIUM_PREVIEWS, FREE_PREVIEW_SECONDS, FREE_WATCH_MINUTES, SUBSCRIPTION_PLANS } from "../config/subscriptions.js";
import { activeSubscription, addBillingInterval, effectiveFeatures, planPrice, plansJson, proratedUpgradeAmount, quotaPeriod, subscriptionJson } from "../services/subscriptions.js";
import { billingJson, createBillingRecord, finalizePaidRecord } from "../services/billing.js";
import { cancelSubscription, createSubscription, fetchPayment, fetchSubscription, verifyCheckoutSignature } from "../services/razorpay.js";
import { createPlaybackToken, probeVideoDuration, protectedPlaylist, verifyPlaybackToken } from "../services/media.js";
import { MAX_SUBTITLE_BYTES, previewSubtitles, subtitlePath, validateSubtitle } from "../services/subtitles.js";
import { contentAccess } from "../services/content-access.js";
import { createMediaQueue } from "../services/media-queue.js";
import { deleteStored, deleteStoredPrefix, putFile, readStoredBuffer, sendStoredFile, storageKey, storedMetadata } from "../services/storage.js";

const idIsValid = id => mongoose.isValidObjectId(id);
const clean = value => typeof value === "string" ? value.trim() : "";
const bad = (res, message) => res.status(400).json({ error: message });
const missing = res => res.status(404).json({ error: "Resource not found" });
const STANDARD_CATEGORY_NAMES = ["Gaming", "APIs", "3D computer graphics", "News", "Computer Hardware", "Electronic components", "Trailers", "Music", "Mods", "Minecraft: Java & Bedrock Edition", "Mixes", "Live", "Tamil Cinema", "Japanese", "Cooking", "Education", "Sports", "Travel", "Film & Animation", "Science & Technology"];
const categoryKey = value => clean(value).toLocaleLowerCase("en");
export const categoryAssignableTo = (category, channelId) => Boolean(category && (!category.owner || String(category.owner._id || category.owner) === String(channelId)));

async function ensureStandardCategories() {
  await Promise.all(STANDARD_CATEGORY_NAMES.map(name => Category.updateOne(
    { owner: null, nameKey: categoryKey(name) },
    { $setOnInsert: { name, nameKey: categoryKey(name), owner: null } },
    { upsert: true },
  )));
}

function categoryJson(category) {
  if (!category?.name) return null;
  const owner = category.owner && typeof category.owner === "object" ? category.owner : null;
  return { id: String(category._id), name: category.name, custom: Boolean(category.owner), owner: owner ? { id: String(owner._id), handle: owner.handle } : null };
}
const auth = (req, res, next) => req.isAuthenticated() ? next() : res.status(401).json({ error: "Not authenticated" });

function originGuard(config) {
  return (req, res, next) => {
    const origin = req.get("origin");
    if (origin !== config.frontendOrigin && origin !== config.backendOrigin) {
      return res.status(403).json({ error: "Invalid request origin" });
    }
    next();
  };
}

function pagination(req, res) {
  const parse = (value, fallback) => value === undefined ? fallback : Number(value);
  const page = parse(req.query.page, 1);
  const limit = parse(req.query.limit, 20);
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || (page - 1) * limit > Number.MAX_SAFE_INTEGER) {
    bad(res, "Invalid page or limit");
    return null;
  }
  return { page, limit, skip: (page - 1) * limit };
}

function channelJson(channel, owner = channel.owner) {
  return {
    id: String(channel._id), name: channel.name, handle: channel.handle,
    description: channel.description, createdAt: channel.createdAt,
    picture: owner?.picture || owner?.googlePicture || "",
  };
}

function videoJson(video, owner = video.channel?.owner) {
  const id = String(video._id);
  return {
    id, channel: channelJson(video.channel, owner), name: video.name,
    description: video.description, createdAt: video.createdAt,
    thumbnailUrl: `/api/videos/${id}/thumbnail`,
    subtitleLanguage: video.subtitleLanguage || null, category: categoryJson(video.category),
    accessLevel: video.accessLevel || "public", processingStatus: video.processingStatus || "pending",
    paidReleaseAt: video.paidReleaseAt || null, publicReleaseAt: video.publicReleaseAt || null, courseOnly: Boolean(video.courseOnly),
    durationSeconds: video.durationSeconds || 0, availableQualities: (video.renditions || []).map(item => item.quality).sort((a, b) => a - b),
    previewIntervalSeconds: video.previewIntervalSeconds || 10, previewCount: video.previewCount || 0,
  };
}

function courseJson(course, progressMap = new Map()) {
  const lessons = (course.lessons || []).filter(lesson => lesson.video).map(lesson => ({
    title: lesson.title || lesson.video.name, video: videoJson(lesson.video), completed: Boolean(progressMap.get(String(lesson.video._id))?.completed),
  }));
  return {
    id: String(course._id), title: course.title, description: course.description || "", status: course.status,
    thumbnailUrl: course.thumbnailFile ? `/api/courses/${course._id}/thumbnail` : lessons[0]?.video.thumbnailUrl || null,
    channel: channelJson(course.channel), lessons, progress: { completed: lessons.filter(lesson => lesson.completed).length, total: lessons.length }, createdAt: course.createdAt, updatedAt: course.updatedAt,
  };
}

function progressJson(progress) {
  if (!progress) return null;
  return {
    positionSeconds: progress.positionSeconds || 0,
    durationSeconds: progress.durationSeconds || 0,
    watchedPercent: progress.watchedPercent || 0,
    completed: Boolean(progress.completed),
    lastWatchedAt: progress.lastWatchedAt || null,
  };
}

function downloadJson(download) {
  const video = download.video;
  return {
    id: String(download._id), status: download.status, plan: download.plan || "free", fileSize: download.fileSize || video?.videoSize || 0,
    downloadDate: download.downloadedAt || download.createdAt, failureReason: download.failureReason || "",
    video: video ? { id: String(video._id), name: video.name, thumbnailUrl: `/api/videos/${video._id}/thumbnail` } : null,
  };
}

async function ensureCommentHidden(report) {
  await Comment.updateOne(
    { _id: report.comment, "moderationHistory.report": { $ne: report._id } },
    { $set: { moderationStatus: "hidden" }, $push: { moderationHistory: { action: "hide", administrator: report.reviewedBy, report: report._id, at: report.reviewedAt } } },
  );
}

async function detectFile(filePath) {
  const handle = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(32);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const data = buffer.subarray(0, bytesRead);
    if (data.length >= 12 && data.toString("ascii", 4, 8) === "ftyp") return { mime: "video/mp4", ext: ".mp4" };
    if (data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return { mime: "video/webm", ext: ".webm" };
    if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { mime: "image/jpeg", ext: ".jpg" };
    if (data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { mime: "image/png", ext: ".png" };
    if (data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return { mime: "image/webp", ext: ".webp" };
    return null;
  } finally {
    await handle.close();
  }
}

function uploadMiddleware(config) {
  const stageDir = path.join(config.uploadDir, "staging");
  const storage = multer.diskStorage({
    destination: (req, file, callback) => callback(null, stageDir),
    filename: (req, file, callback) => callback(null, randomUUID()),
  });
  const upload = multer({
    storage,
    limits: { files: 3, fields: 4, parts: 8, fileSize: config.maxVideoBytes, fieldSize: 6000 },
    fileFilter: (req, file, callback) => {
      if (file.fieldname === "video" && ["video/mp4", "video/webm"].includes(file.mimetype)) return callback(null, true);
      if (file.fieldname === "thumbnail" && ["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) return callback(null, true);
      if (file.fieldname === "subtitle" && /\.vtt$/i.test(file.originalname)) return callback(null, true);
      callback(Object.assign(new Error("Unsupported media type"), { status: 415 }));
    },
  }).fields([{ name: "video", maxCount: 1 }, { name: "thumbnail", maxCount: 1 }, { name: "subtitle", maxCount: 1 }]);
  return (req, res, next) => upload(req, res, async error => {
    if (!error) return next();
    await Promise.allSettled(Object.values(req.files || {}).flat().map(file => rm(file.path, { force: true })));
    if (error instanceof multer.MulterError) {
      const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      return res.status(status).json({ error: error.message });
    }
    return res.status(error.status || 400).json({ error: error.message });
  });
}

export async function prepareUploads(config) {
  await Promise.all(["staging", "videos", "thumbnails", "media", "ads", "courses"].map(folder => mkdir(path.join(config.uploadDir, folder), { recursive: true })));
}

export function createApiRouter(config) {
  const router = Router();
  const subscriptionPlans = config.subscriptionPlans || SUBSCRIPTION_PLANS;
  const guarded = [auth, originGuard(config)];
  const administrator = (req, res, next) => {
    if (!req.isAuthenticated()) return res.status(401).json({ error: "Not authenticated" });
    if (!config.adminEmails?.includes(req.user.email?.toLowerCase())) return res.status(403).json({ error: "Administrator access required" });
    next();
  };
  const adminWrite = [administrator, originGuard(config)];
  const mediaQueue = createMediaQueue({ concurrency: config.mediaTransferConcurrency, limit: config.mediaTransferQueueLimit });
  const uploadAdvertisement = multer({
    storage: multer.diskStorage({ destination: (req, file, callback) => callback(null, path.join(config.uploadDir, "staging")), filename: (req, file, callback) => callback(null, randomUUID()) }),
    limits: { files: 1, fields: 2, parts: 4, fileSize: Math.min(Number.isSafeInteger(config.maxVideoBytes) ? config.maxVideoBytes : 100 * 1024 * 1024, 100 * 1024 * 1024), fieldSize: 256 },
    fileFilter: (req, file, callback) => ["video/mp4", "video/webm"].includes(file.mimetype) ? callback(null, true) : callback(Object.assign(new Error("Advertisement must be MP4 or WebM"), { status: 415 })),
  }).single("video");
  const uploadCourseThumbnail = multer({
    storage: multer.diskStorage({ destination: (req, file, callback) => callback(null, path.join(config.uploadDir, "staging")), filename: (req, file, callback) => callback(null, randomUUID()) }),
    limits: { files: 1, fields: 0, parts: 2, fileSize: config.maxThumbnailBytes || 5 * 1024 * 1024 },
    fileFilter: (req, file, callback) => ["image/jpeg", "image/png", "image/webp"].includes(file.mimetype) ? callback(null, true) : callback(Object.assign(new Error("Thumbnail must be JPEG, PNG, or WebP"), { status: 415 })),
  }).single("thumbnail");

  function clientMetadata(req) {
    const userAgent = req.get("user-agent") || "Unknown";
    const browser = /Edg\//.test(userAgent) ? "Microsoft Edge" : /OPR\//.test(userAgent) ? "Opera" : /Chrome\//.test(userAgent) ? "Chrome" :
      /Firefox\//.test(userAgent) ? "Firefox" : /Safari\//.test(userAgent) ? "Safari" : "Unknown";
    const platform = /Android/i.test(userAgent) ? "Android" : /iPad/i.test(userAgent) ? "iPadOS" : /iPhone/i.test(userAgent) ? "iOS" :
      /Windows/i.test(userAgent) ? "Windows" : /Macintosh/i.test(userAgent) ? "macOS" : /Linux/i.test(userAgent) ? "Linux" : "Unknown platform";
    const kind = /iPad|Tablet/i.test(userAgent) ? "Tablet" : /Mobi|Android|iPhone/i.test(userAgent) ? "Mobile" : "Desktop";
    return { ipAddress: req.ip || req.socket?.remoteAddress || "Unknown", deviceInformation: `${kind} · ${platform}`, browser, userAgent: userAgent.slice(0, 1000) };
  }

  function createDownloadLog(req, { video, download = null, plan, status, failureReason = "" }) {
    return DownloadLog.create({ user: req.user._id, video, userId: String(req.user._id), videoId: String(video), download,
      subscriptionPlan: plan, status, failureReason, ...clientMetadata(req) });
  }

  async function releaseReservation(download, reason = "Download interrupted") {
    const hadReservation = download.quotaReserved;
    const changed = await Download.findOneAndUpdate(
      { _id: download._id, status: { $ne: "completed" }, ...(hadReservation ? { quotaReserved: true } : { quotaReserved: false, status: "reserving" }) },
      { $set: { quotaReserved: false, status: "failed", failureReason: reason } },
      { returnDocument: "after" },
    );
    if (changed && hadReservation) await DownloadQuota.updateOne(
      { user: download.user, periodKey: download.periodKey, used: { $gt: 0 } },
      { $inc: { used: -1 } },
    );
    if (changed) await Promise.all([
      DownloadLock.deleteOne({ user: download.user, download: download._id }),
      download.currentLog ? DownloadLog.updateOne({ _id: download.currentLog }, { $set: { status: "failed", failureReason: reason } }) : Promise.resolve(),
    ]);
  }

  async function recoverExpiredReservations(userId) {
    const expired = await Download.find({
      user: userId, $or: [{ quotaReserved: false, status: "reserving" }, { quotaReserved: true, status: { $in: ["pending", "downloading"] } }],
      authorizationExpiresAt: { $lte: new Date() },
    }).limit(50);
    await Promise.all(expired.map(download => releaseReservation(download)));
  }

  async function quotaJson(user) {
    const period = quotaPeriod(user, new Date(), subscriptionPlans);
    const quota = await DownloadQuota.findOne({ user: user._id, periodKey: period.periodKey });
    const used = quota?.used || 0;
    return { plan: period.plan, limit: period.limit, used, remaining: Math.max(0, period.limit - used),
      resetsAt: period.periodEndsAt, timezone: period.timezone };
  }
  function usagePeriod(now = new Date()) {
    const shifted = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
    return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
  }
  async function usageJson(user) {
    const features = effectiveFeatures(user, subscriptionPlans);
    if (features.watchMinutesPerDay === null) return { watchSeconds: 0, watchLimitSeconds: null, remainingWatchSeconds: null, premiumPreviewsUsed: 0, premiumPreviewsLimit: null };
    const usage = await UsageCounter.findOne({ user: user._id, periodKey: usagePeriod() });
    const watchSeconds = usage?.watchSeconds || 0;
    return { watchSeconds, watchLimitSeconds: FREE_WATCH_MINUTES * 60, remainingWatchSeconds: Math.max(0, FREE_WATCH_MINUTES * 60 - watchSeconds), premiumPreviewsUsed: usage?.premiumVideos?.length || 0, premiumPreviewsLimit: FREE_PREMIUM_PREVIEWS };
  }
  async function requireContentAccess(req, res, video) {
    if (req.isAuthenticated()) {
      if (config.adminEmails?.includes(req.user.email?.toLowerCase())) return { allowed: true, paid: true, features: effectiveFeatures(req.user, subscriptionPlans) };
      const owner = await Channel.exists({ _id: video.channel, owner: req.user._id });
      if (owner) return { allowed: true, paid: Boolean(activeSubscription(req.user)), features: effectiveFeatures(req.user, subscriptionPlans) };
    }
    const access = contentAccess(video, req.isAuthenticated() ? req.user : null, subscriptionPlans);
    if (!access.allowed) res.status(access.code === "NOT_RELEASED" ? 425 : 403).json({ error: access.message, code: access.code });
    return access;
  }
  async function resumeSubmission(req, res, kind, payload) {
    if (config.recaptchaSiteKey === undefined || !req.body?.requestId) return false;
    if (typeof req.body.requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(req.body.requestId)) { bad(res, "Invalid request ID"); return true; }
    const existing = await ModerationOperation.findOne({ operationId: operationId(req.user._id, kind, req.body.requestId) });
    if (!existing) return false;
    if (JSON.stringify(existing.payload) !== JSON.stringify(payload)) { res.status(409).json({ error: "Request ID already used for another action" }); return true; }
    const comment = await Comment.findById(existing.comment);
    if (!comment) { res.status(409).json({ error: "Request is processing. Retry shortly" }); return true; }
    if (existing.state !== "complete") await finishOperation(existing, kind, { text: comment.text, version: 0 });
    res.status(200).json({ comment: serializeComment({ ...comment.toObject(), user: req.user }) });
    return true;
  }

  router.post("/channels", guarded, async (req, res) => {
    const name = clean(req.body?.name);
    const handle = clean(req.body?.handle).replace(/^@/, "").toLowerCase();
    const description = req.body?.description === undefined ? "" : clean(req.body.description);
    if (!name || name.length > 100 || !/^[a-z0-9_]{3,30}$/.test(handle) ||
        (req.body?.description !== undefined && typeof req.body.description !== "string") || description.length > 500) {
      return bad(res, "Invalid channel name, handle, or description");
    }
    try {
      const channel = await Channel.create({ owner: req.user._id, name, handle, description });
      return res.status(201).json({ channel: channelJson(channel, req.user) });
    } catch (error) {
      if (error.code === 11000) return res.status(409).json({ error: "Channel or handle already exists" });
      throw error;
    }
  });

  router.get("/channels/me", auth, async (req, res) => {
    const channel = await Channel.findOne({ owner: req.user._id });
    return channel ? res.json({ channel: channelJson(channel, req.user) }) : missing(res);
  });

  router.get("/channels/:channelId", async (req, res) => {
    if (!idIsValid(req.params.channelId)) return bad(res, "Invalid channel ID");
    const channel = await Channel.findById(req.params.channelId).populate("owner", "picture googlePicture");
    return channel ? res.json({ channel: channelJson(channel) }) : missing(res);
  });

  router.post("/videos", guarded, uploadMiddleware(config), async (req, res) => {
    const files = Object.values(req.files || {}).flat();
    const finalFiles = [];
    const storedKeys = [];
    let savedVideo = null;
    const cleanStaged = () => Promise.allSettled(files.map(file => rm(file.path, { force: true })));
    try {
      const channel = await Channel.findOne({ owner: req.user._id });
      if (!channel) {
        await cleanStaged();
        return res.status(403).json({ error: "Create a channel before uploading" });
      }
      const name = clean(req.body?.name);
      const description = req.body?.description === undefined ? "" : clean(req.body.description);
      const video = req.files?.video?.[0];
      const thumbnail = req.files?.thumbnail?.[0];
      const subtitle = req.files?.subtitle?.[0];
      let category = null;
      if (req.body?.categoryId) {
        if (!idIsValid(req.body.categoryId)) { await cleanStaged(); return bad(res, "Invalid category ID"); }
        category = await Category.findOne({ _id: req.body.categoryId, $or: [{ owner: null }, { owner: channel._id }] });
        if (!categoryAssignableTo(category, channel._id)) { await cleanStaged(); return res.status(403).json({ error: "Choose a standard category or one owned by your channel" }); }
      }
      if (!video || !thumbnail || !name || name.length > 100 ||
          (req.body?.description !== undefined && typeof req.body.description !== "string") || description.length > 5000) {
        await cleanStaged();
        return bad(res, "Video, thumbnail, and a valid name are required");
      }
      if (thumbnail.size > config.maxThumbnailBytes) {
        await cleanStaged();
        return res.status(413).json({ error: "Thumbnail is too large" });
      }
      let subtitleLanguage = null;
      if (subtitle) {
        if (subtitle.size > MAX_SUBTITLE_BYTES) {
          return res.status(413).json({ error: "Subtitle file must be 1 MB or smaller" });
        }
        const result = validateSubtitle(await readFile(subtitle.path), req.body?.subtitleLanguage);
        if (result.error) return bad(res, result.error);
        subtitleLanguage = result.language;
      }
      const [videoType, thumbnailType] = await Promise.all([detectFile(video.path), detectFile(thumbnail.path)]);
      if (!videoType || !["video/mp4", "video/webm"].includes(videoType.mime) || video.mimetype !== videoType.mime ||
          !thumbnailType || !["image/jpeg", "image/png", "image/webp"].includes(thumbnailType.mime) || thumbnail.mimetype !== thumbnailType.mime) {
        await cleanStaged();
        return res.status(415).json({ error: "Unsupported media type" });
      }
      const videoFile = randomUUID() + videoType.ext;
      const thumbnailFile = randomUUID() + thumbnailType.ext;
      const videoPath = path.join(config.uploadDir, "videos", videoFile);
      const thumbnailPath = path.join(config.uploadDir, "thumbnails", thumbnailFile);
      await rename(video.path, videoPath);
      finalFiles.push(videoPath);
      await rename(thumbnail.path, thumbnailPath);
      finalFiles.push(thumbnailPath);
      await putFile(config, storageKey("videos", videoFile), videoPath, videoType.mime);
      storedKeys.push(storageKey("videos", videoFile));
      await putFile(config, storageKey("thumbnails", thumbnailFile), thumbnailPath, thumbnailType.mime);
      storedKeys.push(storageKey("thumbnails", thumbnailFile));
      if (subtitle) {
        const destination = subtitlePath(config.uploadDir, videoFile);
        await rename(subtitle.path, destination);
        finalFiles.push(destination);
        const key = storageKey("videos", path.basename(destination));
        await putFile(config, key, destination, "text/vtt; charset=utf-8");
        storedKeys.push(key);
      }
      savedVideo = await Video.create({ channel: channel._id, category: category?._id || null, name, description, videoFile, thumbnailFile, videoMime: videoType.mime, thumbnailMime: thumbnailType.mime, videoSize: video.size, subtitleLanguage });
      await MediaJob.create({ video: savedVideo._id });
      return res.status(201).json({ video: videoJson({ ...savedVideo.toObject(), category, channel }, req.user) });
    } finally {
      await cleanStaged();
      if (!res.headersSent) {
        await Promise.allSettled(finalFiles.map(file => rm(file, { force: true })));
        await Promise.allSettled(storedKeys.map(key => deleteStored(config, key)));
        if (savedVideo) await Video.deleteOne({ _id: savedVideo._id }).catch(console.error);
      }
    }
  });

  const uploadSubtitle = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_SUBTITLE_BYTES + 1, files: 1, fields: 1, fieldSize: 128, parts: 3 },
  }).single("subtitle");

  router.post("/videos/:videoId/subtitles", guarded, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const channel = await Channel.findOne({ owner: req.user._id }).select("_id");
    if (!channel) return missing(res);
    const filter = { _id: req.params.videoId, channel: channel._id };
    const video = await Video.findOne(filter).select("videoFile subtitleLanguage");
    if (!video) return missing(res);
    if (video.subtitleLanguage) return res.status(409).json({ error: "This video already has subtitles" });
    const error = await new Promise(resolve => uploadSubtitle(req, res, resolve));
    if (error?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "Subtitle file must be 1 MB or smaller" });
    if (error) return bad(res, "Send one subtitle file and its language code");
    const subtitle = req.file;
    if (!subtitle || !/\.vtt$/i.test(subtitle.originalname)) return bad(res, "Choose a WebVTT (.vtt) subtitle file");
    if (subtitle.size > MAX_SUBTITLE_BYTES) return res.status(413).json({ error: "Subtitle file must be 1 MB or smaller" });
    const result = validateSubtitle(subtitle.buffer, req.body?.subtitleLanguage);
    if (result.error) return bad(res, result.error);

    const subtitleFile = `${path.parse(video.videoFile).name}-${randomUUID()}.vtt`;
    const destination = subtitlePath(config.uploadDir, subtitleFile);
    await writeFile(destination, subtitle.buffer, { flag: "wx" });
    const storedSubtitle = storageKey("videos", path.basename(destination));
    await putFile(config, storedSubtitle, destination, "text/vtt; charset=utf-8");
    const update = await Video.updateOne({ ...filter, subtitleLanguage: null }, { $set: { subtitleFile, subtitleLanguage: result.language } });
    if (!update.modifiedCount) {
      await rm(destination, { force: true });
      await deleteStored(config, storedSubtitle);
      return res.status(409).json({ error: "This video already has subtitles" });
    }
    return res.status(201).json({ subtitleLanguage: result.language });
  });

  function releaseSchedule(body) {
    const parseOptional = (value, field) => {
      if (value === null || value === "" || value === undefined) return null;
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) throw Object.assign(new Error(`${field} must be a valid date`), { status: 400 });
      return date;
    };
    const paidReleaseAt = parseOptional(body?.paidReleaseAt, "Paid release");
    let publicReleaseAt = parseOptional(body?.publicReleaseAt, "Public release");
    if (paidReleaseAt && !publicReleaseAt) publicReleaseAt = new Date(paidReleaseAt.getTime() + 24 * 60 * 60 * 1000);
    if (paidReleaseAt && publicReleaseAt && publicReleaseAt <= paidReleaseAt) throw Object.assign(new Error("Public release must be after the paid release"), { status: 400 });
    return { paidReleaseAt, publicReleaseAt };
  }

  router.patch("/videos/:videoId/release", guarded, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const channel = await Channel.findOne({ owner: req.user._id }).select("_id");
    if (!channel) return missing(res);
    let schedule;
    try { schedule = releaseSchedule(req.body); } catch (error) { return res.status(error.status || 400).json({ error: error.message }); }
    const video = await Video.findOneAndUpdate({ _id: req.params.videoId, channel: channel._id }, { $set: schedule }, { returnDocument: "after" }).populate("category").populate({ path: "channel", populate: { path: "owner", select: "picture googlePicture" } });
    if (!video) return missing(res);
    res.json({ video: videoJson(video) });
  });

  router.get("/categories", async (_req, res) => {
    const usedCategoryIds = await Video.distinct("category", { category: { $ne: null } });
    const categories = await Category.find({ _id: { $in: usedCategoryIds } }).populate("owner", "handle").sort({ owner: 1, nameKey: 1 });
    res.json({ items: categories.map(categoryJson) });
  });

  router.get("/channels/me/categories", guarded, async (req, res) => {
    const channel = await Channel.findOne({ owner: req.user._id }).select("_id handle");
    if (!channel) return missing(res);
    await ensureStandardCategories();
    const categories = await Category.find({ $or: [{ owner: null }, { owner: channel._id }] }).populate("owner", "handle").sort({ owner: 1, nameKey: 1 });
    res.json({ items: categories.map(categoryJson) });
  });

  router.post("/categories", guarded, async (req, res) => {
    const channel = await Channel.findOne({ owner: req.user._id }).select("_id handle");
    if (!channel) return missing(res);
    const name = clean(req.body?.name);
    if (!name || name.length > 60) return bad(res, "Category name must be between 1 and 60 characters");
    try {
      const category = await Category.create({ name, nameKey: categoryKey(name), owner: channel._id });
      await category.populate("owner", "handle");
      return res.status(201).json({ category: categoryJson(category) });
    } catch (error) {
      if (error?.code === 11000) return res.status(409).json({ error: "Your channel already has this category" });
      throw error;
    }
  });

  router.patch("/videos/:videoId/category", guarded, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const channel = await Channel.findOne({ owner: req.user._id }).select("_id");
    if (!channel) return missing(res);
    let category = null;
    if (req.body?.categoryId) {
      if (!idIsValid(req.body.categoryId)) return bad(res, "Invalid category ID");
      category = await Category.findOne({ _id: req.body.categoryId, $or: [{ owner: null }, { owner: channel._id }] });
      if (!categoryAssignableTo(category, channel._id)) return res.status(403).json({ error: "Choose a standard category or one owned by your channel" });
    }
    const video = await Video.findOneAndUpdate({ _id: req.params.videoId, channel: channel._id }, { $set: { category: category?._id || null } }, { returnDocument: "after" })
      .populate("category").populate({ path: "channel", populate: { path: "owner", select: "picture googlePicture" } });
    return video ? res.json({ video: videoJson(video) }) : missing(res);
  });

  async function ownedLessonIds(req, lessons) {
    if (!Array.isArray(lessons) || lessons.length > 100) return null;
    const channel = await Channel.findOne({ owner: req.user._id });
    if (!channel) return null;
    const normalized = lessons.map(item => ({ video: item?.video, title: clean(item?.title).slice(0, 120) }));
    if (normalized.some(item => !idIsValid(item.video))) return null;
    const unique = [...new Set(normalized.map(item => String(item.video)))];
    const count = await Video.countDocuments({ _id: { $in: unique }, channel: channel._id, processingStatus: "ready" });
    return count === unique.length ? { channel, lessons: normalized } : null;
  }

  router.get("/courses", async (req, res) => {
    const paging = pagination(req, res); if (!paging) return;
    const [items, total] = await Promise.all([
      Course.find({ status: "published" }).sort({ updatedAt: -1 }).skip(paging.skip).limit(paging.limit)
        .populate({ path: "channel", populate: { path: "owner", select: "picture googlePicture" } }).populate({ path: "lessons.video", populate: { path: "channel", populate: { path: "owner", select: "picture googlePicture" } } }),
      Course.countDocuments({ status: "published" }),
    ]);
    res.json({ items: items.map(courseJson), total, page: paging.page, limit: paging.limit });
  });

  router.get("/courses/mine", auth, async (req, res) => {
    const channel = await Channel.findOne({ owner: req.user._id });
    if (!channel) return res.json({ items: [] });
    const items = await Course.find({ channel: channel._id }).sort({ updatedAt: -1 })
      .populate({ path: "channel", populate: { path: "owner", select: "picture googlePicture" } }).populate({ path: "lessons.video", populate: { path: "channel", populate: { path: "owner", select: "picture googlePicture" } } });
    res.json({ items: items.map(courseJson) });
  });

  router.get("/courses/:courseId", async (req, res) => {
    if (!idIsValid(req.params.courseId)) return bad(res, "Invalid premium course ID");
    const course = await Course.findById(req.params.courseId)
      .populate({ path: "channel", populate: { path: "owner", select: "picture googlePicture" } }).populate({ path: "lessons.video", populate: { path: "channel", populate: { path: "owner", select: "picture googlePicture" } } });
    if (!course) return missing(res);
    const owner = req.isAuthenticated() && String(course.channel.owner?._id) === String(req.user._id);
    const admin = req.isAuthenticated() && config.adminEmails?.includes(req.user.email?.toLowerCase());
    if (course.status !== "published" && !owner && !admin) return missing(res);
    const progress = req.isAuthenticated() ? await WatchProgress.find({ user: req.user._id, video: { $in: course.lessons.map(lesson => lesson.video._id) } }).select("video completed watchedPercent") : [];
    res.json({ course: courseJson(course, new Map(progress.map(item => [String(item.video), item]))) });
  });

  router.post("/courses", guarded, async (req, res) => {
    const title = clean(req.body?.title), description = clean(req.body?.description);
    const owned = await ownedLessonIds(req, req.body?.lessons || []);
    if (!title || title.length > 120 || description.length > 3000 || !owned) return bad(res, "A premium course title and valid ready videos from your channel are required");
    const status = req.body?.status === "published" ? "published" : "draft";
    if (status === "published" && !owned.lessons.length) return bad(res, "Add at least one lesson before publishing");
    const course = await Course.create({ channel: owned.channel._id, title, description, status, lessons: owned.lessons });
    await Video.updateMany({ _id: { $in: owned.lessons.map(item => item.video) } }, { $set: { courseOnly: true } });
    await course.populate([{ path: "channel", populate: { path: "owner", select: "picture googlePicture" } }, { path: "lessons.video", populate: { path: "channel", populate: { path: "owner", select: "picture googlePicture" } } }]);
    res.status(201).json({ course: courseJson(course) });
  });

  router.patch("/courses/:courseId", guarded, async (req, res) => {
    if (!idIsValid(req.params.courseId)) return bad(res, "Invalid premium course ID");
    const owned = await ownedLessonIds(req, req.body?.lessons || []);
    const title = clean(req.body?.title), description = clean(req.body?.description);
    if (!owned || !title || title.length > 120 || description.length > 3000) return bad(res, "A premium course title and valid ready videos from your channel are required");
    const status = req.body?.status === "published" ? "published" : "draft";
    if (status === "published" && !owned.lessons.length) return bad(res, "Add at least one lesson before publishing");
    const previous = await Course.findOne({ _id: req.params.courseId, channel: owned.channel._id });
    if (!previous) return missing(res);
    const oldIds = previous.lessons.map(item => item.video);
    previous.set({ title, description, status, lessons: owned.lessons });
    await previous.save();
    const nextIds = owned.lessons.map(item => item.video);
    await Video.updateMany({ _id: { $in: nextIds } }, { $set: { courseOnly: true } });
    const removed = oldIds.filter(id => !nextIds.some(next => String(next) === String(id)));
    for (const id of removed) if (!await Course.exists({ "lessons.video": id, _id: { $ne: previous._id } })) await Video.updateOne({ _id: id }, { $set: { courseOnly: false } });
    await previous.populate([{ path: "channel", populate: { path: "owner", select: "picture googlePicture" } }, { path: "lessons.video", populate: { path: "channel", populate: { path: "owner", select: "picture googlePicture" } } }]);
    res.json({ course: courseJson(previous) });
  });

  router.post("/courses/:courseId/thumbnail", ...guarded, (req, res, next) => uploadCourseThumbnail(req, res, error => error ? next(error) : next()), async (req, res) => {
    if (!idIsValid(req.params.courseId) || !req.file) return bad(res, "Choose a premium course thumbnail");
    const channel = await Channel.findOne({ owner: req.user._id }).select("_id");
    const course = channel ? await Course.findOne({ _id: req.params.courseId, channel: channel._id }) : null;
    if (!course) { await rm(req.file.path, { force: true }); return missing(res); }
    let destination = "";
    let storedCourseThumbnail = "";
    try {
      const detected = await detectFile(req.file.path);
      if (!detected || !["image/jpeg", "image/png", "image/webp"].includes(detected.mime) || detected.mime !== req.file.mimetype) return res.status(415).json({ error: "Thumbnail media does not match its file type" });
      const thumbnailFile = `${randomUUID()}${detected.ext}`;
      destination = path.join(config.uploadDir, "courses", thumbnailFile);
      await rename(req.file.path, destination);
      storedCourseThumbnail = storageKey("courses", thumbnailFile);
      await putFile(config, storedCourseThumbnail, destination, detected.mime);
      const old = course.thumbnailFile;
      course.thumbnailFile = thumbnailFile; course.thumbnailMime = detected.mime; await course.save();
      if (old) await Promise.allSettled([rm(path.join(config.uploadDir, "courses", old), { force: true }), deleteStored(config, storageKey("courses", old))]);
      res.status(201).json({ thumbnailUrl: `/api/courses/${course._id}/thumbnail` });
    } finally { await rm(req.file.path, { force: true }); if (!res.headersSent) { if (destination) await rm(destination, { force: true }); if (storedCourseThumbnail) await deleteStored(config, storedCourseThumbnail); } }
  });

  router.get("/courses/:courseId/thumbnail", async (req, res, next) => {
    if (!idIsValid(req.params.courseId)) return missing(res);
    const course = await Course.findById(req.params.courseId).select("thumbnailFile thumbnailMime status channel");
    if (!course?.thumbnailFile) return missing(res);
    if (course.status !== "published") {
      const owner = req.isAuthenticated() && await Channel.exists({ _id: course.channel, owner: req.user._id });
      const admin = req.isAuthenticated() && config.adminEmails?.includes(req.user.email?.toLowerCase());
      if (!owner && !admin) return missing(res);
    }
    return sendStoredFile({ config, key: storageKey("courses", course.thumbnailFile), localPath: path.join(config.uploadDir, "courses", course.thumbnailFile), req, res, next, contentType: course.thumbnailMime, cacheControl: course.status === "published" ? "public, max-age=3600" : "private, no-store" });
  });

  router.get("/videos", async (req, res) => {
    const paging = pagination(req, res);
    if (!paging) return;
    const filter = {};
    if (req.query.categoryId !== undefined) {
      if (!idIsValid(req.query.categoryId)) return bad(res, "Invalid category ID");
      filter.category = req.query.categoryId;
    }
    if (req.query.q !== undefined) {
      const query = clean(req.query.q).slice(0, 100);
      if (query) {
        const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        filter.$or = [{ name: { $regex: escaped, $options: "i" } }, { description: { $regex: escaped, $options: "i" } }];
      }
    }
    if (req.query.channelId !== undefined) {
      if (!idIsValid(req.query.channelId)) return bad(res, "Invalid channel ID");
      filter.channel = req.query.channelId;
    }
    const [videos, total] = await Promise.all([
      Video.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit).populate("category").populate({ path: "channel", populate: { path: "owner", select: "picture googlePicture" } }),
      Video.countDocuments(filter),
    ]);
    res.json({ items: videos.map(video => videoJson(video)), page: paging.page, limit: paging.limit, total });
  });

  router.delete("/videos/:videoId", guarded, async (req, res, next) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const channel = await Channel.findOne({ owner: req.user._id }).select("_id");
    if (!channel) return missing(res);
    const video = await Video.findOne({ _id: req.params.videoId, channel: channel._id });
    if (!video) return missing(res);
    try {
      const subtitleFilePath = video.subtitleLanguage ? subtitlePath(config.uploadDir, video.subtitleFile || video.videoFile) : null;
      const localFiles = [
        path.join(config.uploadDir, "videos", video.videoFile),
        path.join(config.uploadDir, "thumbnails", video.thumbnailFile),
        ...(subtitleFilePath ? [subtitleFilePath] : []),
      ];
      await Promise.all([
        ...localFiles.map(file => rm(file, { force: true })),
        rm(path.join(config.uploadDir, "media", String(video._id)), { recursive: true, force: true }),
        deleteStored(config, storageKey("videos", video.videoFile)),
        deleteStored(config, storageKey("thumbnails", video.thumbnailFile)),
        ...(subtitleFilePath ? [deleteStored(config, storageKey("videos", path.basename(subtitleFilePath)))] : []),
        deleteStoredPrefix(config, storageKey("media", video._id)),
      ]);

      const [comments, downloads] = await Promise.all([
        Comment.find({ video: video._id }).select("_id"),
        Download.find({ video: video._id }).select("_id"),
      ]);
      const commentIds = comments.map(comment => comment._id);
      const downloadIds = downloads.map(download => download._id);
      await Promise.all([
        Video.deleteOne({ _id: video._id, channel: channel._id }),
        MediaJob.deleteMany({ video: video._id }),
        Reaction.deleteMany({ video: video._id }),
        WatchLater.deleteMany({ video: video._id }),
        WatchProgress.deleteMany({ video: video._id }),
        UsageCounter.updateMany({}, { $pull: { premiumVideos: video._id } }),
        Course.updateMany({ "lessons.video": video._id }, { $pull: { lessons: { video: video._id } } }),
        CommentReaction.deleteMany({ comment: { $in: commentIds } }),
        CommentReport.deleteMany({ comment: { $in: commentIds } }),
        CommentTranslation.deleteMany({ comment: { $in: commentIds } }),
        TranslationReport.deleteMany({ comment: { $in: commentIds } }),
        ModerationOperation.deleteMany({ comment: { $in: commentIds } }),
        AdminEvent.deleteMany({ comment: { $in: commentIds } }),
        Comment.deleteMany({ video: video._id }),
        DownloadLock.deleteMany({ download: { $in: downloadIds } }),
        DownloadLog.deleteMany({ video: video._id }),
        Download.deleteMany({ video: video._id }),
      ]);
      return res.status(204).end();
    } catch (error) { return next(error); }
  });

  router.get("/videos/:videoId", async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const video = await Video.findById(req.params.videoId).populate("category").populate({ path: "channel", populate: { path: "owner", select: "picture googlePicture" } });
    if (!video) return missing(res);
    const [likes, dislikes, commentCount, reaction, saved] = await Promise.all([
      Reaction.countDocuments({ video: video._id, type: "like" }),
      Reaction.countDocuments({ video: video._id, type: "dislike" }),
      Comment.countDocuments({ video: video._id }),
      req.isAuthenticated() ? Reaction.findOne({ video: video._id, user: req.user._id }) : null,
      req.isAuthenticated() ? WatchLater.exists({ video: video._id, user: req.user._id }) : null,
    ]);
    res.json({ video: { ...videoJson(video), likes, dislikes, commentCount, myReaction: reaction?.type || null, saved: Boolean(saved) } });
  });

  router.get("/videos/:videoId/thumbnail", async (req, res, next) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const video = await Video.findById(req.params.videoId);
    if (!video) return missing(res);
    return sendStoredFile({ config, key: storageKey("thumbnails", video.thumbnailFile), localPath: path.join(config.uploadDir, "thumbnails", video.thumbnailFile), req, res, next, contentType: video.thumbnailMime, cacheControl: "public, max-age=3600" });
  });

  router.get("/videos/:videoId/previews/:frame", async (req, res, next) => {
    if (!idIsValid(req.params.videoId) || !/^\d{1,5}\.jpg$/.test(req.params.frame)) return missing(res);
    const video = await Video.findById(req.params.videoId).select("channel thumbnailFile thumbnailMime previewCount paidReleaseAt publicReleaseAt courseOnly");
    if (!video) return missing(res);
    const access = await requireContentAccess(req, res, video);
    if (!access.allowed) return;
    const frame = Number(req.params.frame.slice(0, -4));
    const previewPath = path.join(config.uploadDir, "media", String(video._id), "previews", `preview-${String(frame).padStart(5, "0")}.jpg`);
    const previewKey = storageKey("media", video._id, "previews", `preview-${String(frame).padStart(5, "0")}.jpg`);
    if (await storedMetadata(config, previewKey, previewPath)) return sendStoredFile({ config, key: previewKey, localPath: previewPath, req, res, next, contentType: "image/jpeg", cacheControl: "private, no-store" });
    return sendStoredFile({ config, key: storageKey("thumbnails", video.thumbnailFile), localPath: path.join(config.uploadDir, "thumbnails", video.thumbnailFile), req, res, next, contentType: video.thumbnailMime, cacheControl: "private, no-store" });
  });

  router.get("/videos/:videoId/stream", (req, res) => res.status(410).json({ error: "Direct original-file streaming has been replaced by protected playback", code: "PROTECTED_PLAYBACK_REQUIRED" }));

  router.post("/videos/:videoId/playback", async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const video = await Video.findById(req.params.videoId);
    if (!video) return missing(res);
    const access = await requireContentAccess(req, res, video);
    if (!access.allowed) return;
    if (video.processingStatus !== "ready" || !video.renditions?.length) return res.status(409).json({ error: video.processingStatus === "failed" ? "Video processing failed" : "Video is still being prepared", code: "VIDEO_PROCESSING" });
    const signedIn = req.isAuthenticated();
    const features = access.features;
    let previewSeconds = null;
    let usage = null;
    if (signedIn && features.watchMinutesPerDay !== null) {
      const periodKey = usagePeriod();
      let counter = await UsageCounter.findOne({ user: req.user._id, periodKey });
      if (!counter) {
        try { counter = await UsageCounter.create({ user: req.user._id, periodKey }); }
        catch (error) { if (error.code !== 11000) throw error; counter = await UsageCounter.findOne({ user: req.user._id, periodKey }); }
      }
      if (counter.watchSeconds >= FREE_WATCH_MINUTES * 60) return res.status(429).json({ error: "Your Free watch-time allowance is used for today", code: "WATCH_LIMIT_REACHED" });
      if (video.accessLevel === "premium") {
        const alreadyPreviewed = counter.premiumVideos.some(id => String(id) === String(video._id));
        if (!alreadyPreviewed && counter.premiumVideos.length >= FREE_PREMIUM_PREVIEWS) return res.status(403).json({ error: "Your premium previews are used for today", code: "PREVIEW_LIMIT_REACHED" });
        if (!alreadyPreviewed) {
          const reserved = await UsageCounter.updateOne({ _id: counter._id, "premiumVideos.2": { $exists: false } }, { $addToSet: { premiumVideos: video._id } });
          if (!reserved.modifiedCount) return res.status(403).json({ error: "Your premium previews are used for today", code: "PREVIEW_LIMIT_REACHED" });
        }
        previewSeconds = FREE_PREVIEW_SECONDS;
      }
      usage = await usageJson(req.user);
    } else if (!signedIn && video.accessLevel === "premium") previewSeconds = FREE_PREVIEW_SECONDS;
    if (video.accessLevel === "premium" && features.premiumAccess !== true) previewSeconds = FREE_PREVIEW_SECONDS;
    const permitted = video.renditions.filter(item => item.quality <= features.maxQuality).sort((a, b) => a.quality - b.quality);
    const renditions = permitted.length ? permitted : [video.renditions[0]];
    const progress = signedIn ? await WatchProgress.findOne({ user: req.user._id, video: video._id }) : null;
    const token = createPlaybackToken(config, { videoId: String(video._id), userId: signedIn ? String(req.user._id) : null, sessionId: randomUUID(), maxHeight: features.maxQuality, previewSeconds });
    let advertisement = null;
    const adSessionId = clean(req.body?.adSessionId);
    if (!features.adFree && /^[0-9a-f-]{36}$/i.test(adSessionId)) {
      let gate = await AdPlayback.findOne({ sessionId: adSessionId });
      if (!gate) {
        const selected = await Advertisement.findOne({ active: true }).sort({ createdAt: -1 });
        if (selected) {
          try { gate = await AdPlayback.create({ sessionId: adSessionId, user: signedIn ? req.user._id : null, advertisement: selected._id, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) }); }
          catch (error) { if (error.code !== 11000) throw error; gate = await AdPlayback.findOne({ sessionId: adSessionId }); }
        }
      }
      if (gate && !gate.completedAt) {
        const selected = await Advertisement.findOne({ _id: gate.advertisement, active: true });
        if (selected) advertisement = { id: String(selected._id), title: selected.title, durationSeconds: selected.durationSeconds, skipAfterSeconds: 5, sessionId: adSessionId, url: `/api/advertisements/${selected._id}/file?sessionId=${encodeURIComponent(adSessionId)}` };
      }
    }
    res.json({
      playback: {
        manifestUrl: `/api/videos/${video._id}/playlists/master.m3u8?token=${encodeURIComponent(token)}`,
        subtitle: video.subtitleLanguage ? {
          url: `/api/videos/${video._id}/subtitles.vtt?token=${encodeURIComponent(token)}`,
          language: video.subtitleLanguage,
        } : null,
        previewSeconds, maxQuality: features.maxQuality, availableQualities: renditions.map(item => item.quality),
        progress: progressJson(progress), completionPercent: config.watchCompletionPercent || 90, advertisement,
      },
      usage,
    });
  });

  router.get("/videos/:videoId/subtitles.vtt", async (req, res, next) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const claims = verifyPlaybackToken(config, req.query.token, req.params.videoId);
    if (!claims?.sessionId || (claims.userId && (!req.isAuthenticated() || String(req.user._id) !== claims.userId))) {
      return res.status(401).end();
    }
    const video = await Video.findById(req.params.videoId).select("channel videoFile subtitleFile subtitleLanguage accessLevel processingStatus paidReleaseAt publicReleaseAt courseOnly");
    if (!video?.subtitleLanguage || video.processingStatus !== "ready") return missing(res);
    const access = await requireContentAccess(req, res, video);
    if (!access.allowed) return;
    const filePath = subtitlePath(config.uploadDir, video.subtitleFile || video.videoFile);
    const subtitleKey = storageKey("videos", path.basename(filePath));
    const features = effectiveFeatures(claims.userId ? req.user : null, subscriptionPlans);
    const previewLimit = video.accessLevel === "premium" && !features.premiumAccess ? FREE_PREVIEW_SECONDS : claims.previewSeconds;
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    res.type("text/vtt; charset=utf-8");
    if (previewLimit != null) {
      try {
        return res.send(previewSubtitles(await readStoredBuffer(config, subtitleKey, filePath), previewLimit));
      } catch (error) {
        if (error.code === "ENOENT") return res.status(404).end();
        throw error;
      }
    }
    return sendStoredFile({ config, key: subtitleKey, localPath: filePath, req, res, next, contentType: "text/vtt; charset=utf-8" });
  });

  router.get("/videos/:videoId/playlists/master.m3u8", async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const claims = verifyPlaybackToken(config, req.query.token, req.params.videoId);
    if (!claims || claims.userId && (!req.isAuthenticated() || String(req.user._id) !== claims.userId)) return res.status(401).end();
    const video = await Video.findById(req.params.videoId);
    if (!video) return missing(res);
    const access = await requireContentAccess(req, res, video);
    if (!access.allowed) return;
    const renditions = video.renditions.filter(item => item.quality <= claims.maxHeight).sort((a, b) => a.quality - b.quality);
    const body = ["#EXTM3U", "#EXT-X-VERSION:3", ...renditions.flatMap(item => [`#EXT-X-STREAM-INF:BANDWIDTH=${item.quality * 2400},RESOLUTION=${Math.round(item.quality * 16 / 9)}x${item.quality}`, `/api/videos/${video._id}/playlists/${item.quality}.m3u8?token=${encodeURIComponent(req.query.token)}`]), ""].join("\n");
    res.type("application/vnd.apple.mpegurl").send(body);
  });

  router.get("/videos/:videoId/playlists/:quality.m3u8", async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const claims = verifyPlaybackToken(config, req.query.token, req.params.videoId);
    if (!claims || claims.userId && (!req.isAuthenticated() || String(req.user._id) !== claims.userId)) return res.status(401).end();
    const quality = Number(req.params.quality);
    if (!Number.isSafeInteger(quality) || quality > claims.maxHeight) return res.status(403).end();
    const video = await Video.findById(req.params.videoId);
    const rendition = video?.renditions?.find(item => item.quality === quality);
    if (!video || !rendition) return missing(res);
    const access = await requireContentAccess(req, res, video);
    if (!access.allowed) return;
    res.type("application/vnd.apple.mpegurl").send(await protectedPlaylist(config, video, rendition, req.query.token, claims.previewSeconds));
  });

  router.get("/videos/:videoId/segments/:quality/:segment", async (req, res, next) => {
    if (!idIsValid(req.params.videoId) || !/^segment-\d{5}\.ts$/.test(req.params.segment)) return missing(res);
    const claims = verifyPlaybackToken(config, req.query.token, req.params.videoId);
    const quality = Number(req.params.quality);
    if (!claims || quality > claims.maxHeight || claims.userId && (!req.isAuthenticated() || String(req.user._id) !== claims.userId)) return res.status(401).end();
    const segmentIndex = Number(req.params.segment.match(/\d{5}/)?.[0]);
    const video = await Video.findById(req.params.videoId).select("channel accessLevel paidReleaseAt publicReleaseAt courseOnly");
    if (!video) return missing(res);
    const access = await requireContentAccess(req, res, video);
    if (!access.allowed) return;
    const currentFeatures = claims.userId ? effectiveFeatures(req.user, subscriptionPlans) : effectiveFeatures(null, subscriptionPlans);
    if (quality > currentFeatures.maxQuality) return res.status(403).end();
    const currentPreviewLimit = video.accessLevel === "premium" && !currentFeatures.premiumAccess ? FREE_PREVIEW_SECONDS : claims.previewSeconds;
    if (currentPreviewLimit !== null && currentPreviewLimit !== undefined && segmentIndex * 6 >= currentPreviewLimit) return res.status(403).end();
    if (claims.userId && currentFeatures.watchMinutesPerDay !== null) {
      let firstRequest = false;
      const segmentKey = String(segmentIndex);
      try {
        await PlaybackSegment.create({ user: req.user._id, sessionId: claims.sessionId, segmentKey, expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000) });
        firstRequest = true;
      } catch (error) { if (error.code !== 11000) throw error; }
      if (firstRequest) {
        const charged = await UsageCounter.findOneAndUpdate({ user: req.user._id, periodKey: usagePeriod(), watchSeconds: { $lte: FREE_WATCH_MINUTES * 60 - 6 } }, { $inc: { watchSeconds: 6 } }, { returnDocument: "after" });
        if (!charged) {
          await PlaybackSegment.deleteOne({ sessionId: claims.sessionId, segmentKey });
          return res.status(429).end();
        }
      }
    }
    const filePath = path.join(config.uploadDir, "media", req.params.videoId, String(quality), req.params.segment);
    let grant;
    try { grant = await mediaQueue.acquire(req, access.paid); }
    catch (error) {
      if (error.code === "REQUEST_CANCELED") return;
      return res.status(error.status || 503).set("Retry-After", "2").end();
    }
    res.set({ "Cache-Control": "private, no-store", "X-Media-Queue-Wait-Ms": String(grant.waitMs), "Server-Timing": `media-queue;dur=${grant.waitMs}` });
    res.once("close", grant.release);
    res.once("finish", grant.release);
    return sendStoredFile({ config, key: storageKey("media", req.params.videoId, quality, req.params.segment), localPath: filePath, req, res, next, contentType: "video/mp2t" });
  });

  router.post("/videos/:videoId/playback/heartbeat", guarded, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    if (!await Video.exists({ _id: req.params.videoId })) return missing(res);
    const currentTime = Number(req.body?.currentTime);
    const duration = Number(req.body?.duration);
    if (!Number.isFinite(currentTime) || currentTime < 0 || !Number.isFinite(duration) || duration <= 0 || duration > 7 * 24 * 60 * 60) {
      return bad(res, "Invalid playback progress");
    }
    const positionSeconds = Math.min(currentTime, duration);
    const watchedPercent = Math.min(100, positionSeconds / duration * 100);
    const completionPercent = config.watchCompletionPercent || 90;
    const completed = watchedPercent >= completionPercent;
    const now = new Date();
    const update = {
      $set: { positionSeconds, durationSeconds: duration, lastWatchedAt: now },
      $max: { watchedPercent },
      $setOnInsert: { user: req.user._id, video: req.params.videoId },
    };
    if (completed) {
      update.$set.completed = true;
      update.$set.completedAt = now;
    }
    const progress = await WatchProgress.findOneAndUpdate(
      { user: req.user._id, video: req.params.videoId }, update,
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    const features = effectiveFeatures(req.user, subscriptionPlans);
    if (features.watchMinutesPerDay === null) return res.json({ usage: await usageJson(req.user), progress: progressJson(progress) });
    const usage = await usageJson(req.user);
    if (!usage.remainingWatchSeconds) return res.status(429).json({ error: "Your Free watch-time allowance is used for today", code: "WATCH_LIMIT_REACHED", usage });
    res.json({ usage, progress: progressJson(progress) });
  });

  router.post("/me/usage/import", guarded, async (req, res) => {
    const watchSeconds = Math.min(FREE_WATCH_MINUTES * 60, Math.max(0, Math.floor(Number(req.body?.watchSeconds) || 0)));
    const premiumVideoIds = Array.isArray(req.body?.premiumVideoIds) ? [...new Set(req.body.premiumVideoIds)].filter(idIsValid).slice(0, FREE_PREMIUM_PREVIEWS) : [];
    await UsageCounter.updateOne(
      { user: req.user._id, periodKey: usagePeriod() },
      { $max: { watchSeconds }, $addToSet: { premiumVideos: { $each: premiumVideoIds } } }, { upsert: true },
    );
    res.json({ usage: await usageJson(req.user) });
  });

  router.get("/advertisements/:advertisementId/file", async (req, res, next) => {
    if (!idIsValid(req.params.advertisementId) || !/^[0-9a-f-]{36}$/i.test(req.query.sessionId || "")) return missing(res);
    const gate = await AdPlayback.findOne({ sessionId: req.query.sessionId, advertisement: req.params.advertisementId, completedAt: null });
    if (!gate) return res.status(403).end();
    const advertisement = await Advertisement.findOne({ _id: req.params.advertisementId, active: true });
    if (!advertisement) return missing(res);
    return sendStoredFile({ config, key: storageKey("ads", advertisement.videoFile), localPath: path.join(config.uploadDir, "ads", advertisement.videoFile), req, res, next, contentType: advertisement.mimeType });
  });

  router.post("/advertisements/:advertisementId/complete", originGuard(config), async (req, res) => {
    if (!idIsValid(req.params.advertisementId) || !/^[0-9a-f-]{36}$/i.test(req.body?.sessionId || "")) return bad(res, "Invalid advertisement session");
    const gate = await AdPlayback.findOneAndUpdate({ sessionId: req.body.sessionId, advertisement: req.params.advertisementId }, { $set: { completedAt: new Date() } }, { returnDocument: "after" });
    if (!gate) return missing(res);
    res.json({ completed: true });
  });

  router.post("/videos/:videoId/guest-download", async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const video = await Video.findById(req.params.videoId);
    if (!video) return missing(res);
    const access = await requireContentAccess(req, res, video);
    if (!access.allowed) return;
    if (video.accessLevel !== "public") return res.status(403).json({ error: "Premium videos require a paid subscription" });
    const rendition = [...(video.renditions || [])].filter(item => item.quality <= 480).sort((a, b) => b.quality - a.quality)[0];
    if (!rendition) return res.status(409).json({ error: "This video is still being prepared for download" });
    const token = createPlaybackToken(config, { videoId: String(video._id), guestDownload: true, maxHeight: 480 });
    res.json({ fileUrl: `/api/videos/${video._id}/guest-download/file?token=${encodeURIComponent(token)}` });
  });

  router.get("/videos/:videoId/guest-download/file", async (req, res, next) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const claims = verifyPlaybackToken(config, req.query.token, req.params.videoId);
    if (!claims?.guestDownload) return res.status(401).end();
    const video = await Video.findById(req.params.videoId);
    if (!video || video.accessLevel !== "public") return missing(res);
    const access = await requireContentAccess(req, res, video);
    if (!access.allowed) return;
    const rendition = [...(video.renditions || [])].filter(item => item.quality <= 480).sort((a, b) => b.quality - a.quality)[0];
    if (!rendition) return missing(res);
    const filename = `${video.name.replace(/[^a-z0-9 _-]/gi, "").trim() || "video"}.mp4`;
    return sendStoredFile({ config, key: storageKey("media", rendition.downloadFile), localPath: path.join(config.uploadDir, "media", rendition.downloadFile), req, res, next, contentType: "video/mp4", downloadName: filename });
  });

  router.get("/subscriptions/plans", (req, res) => {
    const plans = plansJson(subscriptionPlans).map(plan => ({ ...plan,
      availableIntervals: plan.tier ? Object.keys(BILLING_INTERVALS).filter(interval => config.mockCheckoutEnabled || Boolean(config.razorpayPlanIds[plan.tier]?.[interval])) : [],
    }));
    res.json({ plans, mockCheckoutEnabled: Boolean(config.mockCheckoutEnabled), billingEnabled: Boolean(config.billingEnabled), razorpayKeyId: config.billingEnabled ? config.razorpayKeyId : "" });
  });

  router.get("/me/subscription", auth, async (req, res) => {
    const [usage, records] = await Promise.all([usageJson(req.user), BillingRecord.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(10)]);
    res.json({ subscription: subscriptionJson(req.user), features: effectiveFeatures(req.user, subscriptionPlans), usage, billing: records.map(billingJson) });
  });

  router.post("/me/subscription/preview", guarded, async (req, res) => {
    const tier = req.body?.tier, billingInterval = req.body?.billingInterval || "monthly";
    if (!subscriptionPlans[tier] || !BILLING_INTERVALS[billingInterval]) return bad(res, "Invalid subscription selection");
    const now = new Date(), active = activeSubscription(req.user, now), order = ["bronze", "silver", "gold"];
    const intervalChange = active && billingInterval !== (active.billingInterval || "monthly");
    const immediate = active && order.indexOf(tier) > order.indexOf(active.tier) && !intervalChange;
    const scheduled = Boolean(active && !immediate);
    const amountDueInPaise = immediate ? proratedUpgradeAmount(active.tier, tier, active.startsAt, active.expiresAt, now, subscriptionPlans, active.billingInterval || "monthly") : planPrice(tier, billingInterval, subscriptionPlans);
    const effectiveAt = scheduled ? active.expiresAt : now;
    res.json({ tier, billingInterval, amountDueInPaise, scheduled, effectiveAt, renewalAt: immediate ? active.expiresAt : addBillingInterval(effectiveAt, billingInterval), pendingTier: scheduled ? tier : null, pendingBillingInterval: scheduled ? billingInterval : null });
  });

  router.post("/me/subscription/checkout", guarded, async (req, res) => {
    const tier = req.body?.tier;
    const billingInterval = req.body?.billingInterval || "monthly";
    const requestId = req.body?.requestId;
    if (!subscriptionPlans[tier] || !BILLING_INTERVALS[billingInterval] || typeof requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(requestId)) {
      return bad(res, "Invalid subscription checkout");
    }
    if (config.billingEnabled && !config.mockCheckoutEnabled && !config.razorpayPlanIds[tier]?.[billingInterval]) return res.status(409).json({ error: `The ${billingInterval} term is not configured for ${subscriptionPlans[tier].name}` });
    const duplicate = await BillingRecord.findOne({ user: req.user._id, requestId });
    if (duplicate) return res.json({ checkout: { mode: duplicate.providerSubscriptionId ? "razorpay" : "mock", subscriptionId: duplicate.providerSubscriptionId || null, key: config.razorpayKeyId || null }, record: billingJson(duplicate), duplicate: true });
    const now = new Date();
    const active = activeSubscription(req.user, now);
    const order = ["bronze", "silver", "gold"];
    const tierUpgrade = active && order.indexOf(tier) > order.indexOf(active.tier);
    const intervalChange = active && billingInterval !== (active.billingInterval || "monthly");
    const isImmediateUpgrade = tierUpgrade && !intervalChange;
    const isScheduled = active && !isImmediateUpgrade;
    if (active && tier === active.tier && !intervalChange) return res.status(409).json({ error: "This is already your current plan and term" });

    if (config.billingEnabled) {
      const startAt = isScheduled ? active.expiresAt : now;
      const amountDueInPaise = isImmediateUpgrade ? proratedUpgradeAmount(active.tier, tier, active.startsAt, active.expiresAt, now, subscriptionPlans, active.billingInterval || "monthly") : planPrice(tier, billingInterval, subscriptionPlans);
      const provider = await createSubscription(config, { tier, billingInterval, user: req.user, startAt: isScheduled ? startAt : undefined, addonAmount: isImmediateUpgrade ? amountDueInPaise : 0 });
      let record;
      try {
        record = await createBillingRecord(config, {
          user: req.user._id, userName: req.user.name, userEmail: req.user.email, requestId,
          kind: isImmediateUpgrade ? "upgrade" : active ? "downgrade" : "purchase", fromTier: active?.tier || null, tier, billingInterval,
          amountInPaise: amountDueInPaise, currency: "INR", status: "created", providerSubscriptionId: provider.id,
          replacesSubscriptionId: active?.providerSubscriptionId || "", startsAt: startAt,
          expiresAt: isImmediateUpgrade ? active.expiresAt : addBillingInterval(startAt, billingInterval), nextRenewalAt: isImmediateUpgrade ? active.expiresAt : addBillingInterval(startAt, billingInterval), autoRenew: true,
        });
      } catch (error) {
        await cancelSubscription(config, provider.id, false).catch(console.error);
        throw error;
      }
      await User.updateOne({ _id: req.user._id }, { $set: { "subscription.checkoutRequestId": requestId, ...(isScheduled ? { "subscription.pendingTier": tier, "subscription.pendingBillingInterval": billingInterval, "subscription.pendingSubscriptionId": provider.id } : {}) } });
      return res.status(201).json({ checkout: { mode: "razorpay", key: config.razorpayKeyId, subscriptionId: provider.id, name: config.sellerName || "Video subscription", description: `${subscriptionPlans[tier].name} ${billingInterval} subscription`, prefill: { name: req.user.name, email: req.user.email } }, record: billingJson(record), duplicate: false });
    }

    if (!config.mockCheckoutEnabled) return res.status(503).json({ error: "Subscription checkout is not configured" });
    if (active) {
      const amountDueInPaise = isImmediateUpgrade ? proratedUpgradeAmount(active.tier, tier, active.startsAt, active.expiresAt, now, subscriptionPlans, active.billingInterval || "monthly") : null;
      if (!isImmediateUpgrade) {
        const scheduled = await User.findByIdAndUpdate(req.user._id, { $set: { "subscription.pendingTier": tier, "subscription.pendingBillingInterval": billingInterval, "subscription.checkoutRequestId": requestId } }, { returnDocument: "after" });
        await createBillingRecord(config, {
          user: req.user._id, userName: req.user.name, userEmail: req.user.email, requestId,
          kind: "downgrade", fromTier: active.tier, tier, billingInterval, amountInPaise: planPrice(tier, billingInterval, subscriptionPlans),
          currency: "INR", status: "authorized", startsAt: active.expiresAt,
          expiresAt: addBillingInterval(active.expiresAt, billingInterval), nextRenewalAt: null, autoRenew: false, emailStatus: "not_required",
        });
        return res.json({ checkout: { mode: "mock" }, subscription: subscriptionJson(scheduled), scheduled: true, amountDueInPaise: planPrice(tier, billingInterval, subscriptionPlans) });
      }
      const upgraded = await User.findOneAndUpdate(
        { _id: req.user._id, "subscription.tier": active.tier, "subscription.expiresAt": { $gt: now } },
        { $set: { "subscription.tier": tier, "subscription.billingInterval": billingInterval, "subscription.checkoutRequestId": requestId } },
        { returnDocument: "after", runValidators: true },
      );
      if (!upgraded) return res.status(409).json({ error: "Your subscription changed. Refresh and try again." });
      await createBillingRecord(config, { user: req.user._id, userName: req.user.name, userEmail: req.user.email, requestId, kind: "upgrade", fromTier: active.tier, tier, billingInterval, amountInPaise: amountDueInPaise, currency: "INR", status: "paid", startsAt: now, expiresAt: active.expiresAt, nextRenewalAt: active.expiresAt, autoRenew: false, emailStatus: "not_required" });
      return res.json({ checkout: { mode: "mock" }, subscription: subscriptionJson(upgraded), duplicate: false, upgraded: true, amountDueInPaise });
    }
    const updated = await User.findOneAndUpdate(
      { _id: req.user._id, $or: [{ "subscription.tier": null }, { "subscription.tier": { $exists: false } }, { "subscription.expiresAt": { $lte: now } }] },
      { $set: { subscription: { tier, billingInterval, status: "active", provider: "mock", startsAt: now, expiresAt: addBillingInterval(now, billingInterval), nextRenewalAt: null, autoRenew: false, checkoutRequestId: requestId } } },
      { returnDocument: "after", runValidators: true },
    );
    if (!updated) return res.status(409).json({ error: "Your subscription changed. Refresh and try again." });
    await createBillingRecord(config, { user: req.user._id, userName: req.user.name, userEmail: req.user.email, requestId, kind: "purchase", tier, billingInterval, amountInPaise: planPrice(tier, billingInterval, subscriptionPlans), currency: "INR", status: "paid", startsAt: now, expiresAt: addBillingInterval(now, billingInterval), autoRenew: false, emailStatus: "not_required" });
    res.status(201).json({ checkout: { mode: "mock" }, subscription: subscriptionJson(updated), duplicate: false, upgraded: false, amountDueInPaise: planPrice(tier, billingInterval, subscriptionPlans) });
  });

  router.post("/me/subscription/checkout/confirm", guarded, async (req, res) => {
    const paymentId = req.body?.razorpay_payment_id;
    const subscriptionId = req.body?.razorpay_subscription_id;
    const suppliedSignature = req.body?.razorpay_signature;
    if (!verifyCheckoutSignature(config, { paymentId, subscriptionId, signature: suppliedSignature })) return res.status(400).json({ error: "Payment signature verification failed" });
    const record = await BillingRecord.findOne({ user: req.user._id, providerSubscriptionId: subscriptionId }).sort({ createdAt: -1 });
    if (!record) return missing(res);
    if (record.status === "paid") return res.json({ record: billingJson(record), subscription: subscriptionJson(await User.findById(req.user._id)), duplicate: true });
    const [payment, provider] = await Promise.all([fetchPayment(config, paymentId), fetchSubscription(config, subscriptionId)]);
    if (record.kind === "downgrade") {
      if (payment.status !== "captured" || payment.currency !== record.currency) return res.status(409).json({ error: "Subscription authorization has not been captured" });
      const authorized = await BillingRecord.findByIdAndUpdate(record._id, { $set: { status: "authorized", paymentId, orderId: payment.order_id || "" } }, { returnDocument: "after" });
      if (record.replacesSubscriptionId) await cancelSubscription(config, record.replacesSubscriptionId, true);
      return res.json({ record: billingJson(authorized), subscription: subscriptionJson(req.user), scheduled: true });
    }
    if (payment.status !== "captured" || payment.currency !== record.currency || payment.amount < record.amountInPaise) return res.status(409).json({ error: "Payment has not been captured for the expected amount" });
    if (record.replacesSubscriptionId) await cancelSubscription(config, record.replacesSubscriptionId, true).catch(() => undefined);
    const paid = await finalizePaidRecord(config, record, {
      paymentId, orderId: payment.order_id || "", startsAt: record.startsAt,
      expiresAt: record.expiresAt || (provider.current_end ? new Date(provider.current_end * 1000) : null),
      nextRenewalAt: provider.charge_at ? new Date(provider.charge_at * 1000) : record.nextRenewalAt, autoRenew: true,
    });
    const user = await User.findById(req.user._id);
    res.json({ record: billingJson(paid), subscription: subscriptionJson(user), duplicate: false });
  });

  router.post("/me/subscription/cancel", guarded, async (req, res) => {
    const active = activeSubscription(req.user);
    if (!active) return res.status(409).json({ error: "There is no active paid subscription to cancel" });
    if (active.provider === "razorpay" && active.providerSubscriptionId) await cancelSubscription(config, active.providerSubscriptionId, true);
    const updated = await User.findByIdAndUpdate(req.user._id, { $set: { "subscription.autoRenew": false, "subscription.cancelAtPeriodEnd": true, "subscription.nextRenewalAt": null } }, { returnDocument: "after" });
    await createBillingRecord(config, { user: req.user._id, userName: req.user.name, userEmail: req.user.email, kind: "cancellation", tier: active.tier, billingInterval: active.billingInterval || "monthly", amountInPaise: 0, currency: "INR", status: "canceled", providerSubscriptionId: active.providerSubscriptionId || "", startsAt: active.startsAt, expiresAt: active.expiresAt, autoRenew: false, emailStatus: "not_required" });
    res.json({ subscription: subscriptionJson(updated) });
  });

  router.get("/me/billing", auth, async (req, res) => {
    const paging = pagination(req, res); if (!paging) return;
    const [records, total] = await Promise.all([BillingRecord.find({ user: req.user._id }).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit), BillingRecord.countDocuments({ user: req.user._id })]);
    res.json({ items: records.map(billingJson), total, page: paging.page, limit: paging.limit });
  });

  router.get("/me/billing/:recordId", auth, async (req, res) => {
    if (!idIsValid(req.params.recordId)) return bad(res, "Invalid billing record ID");
    const record = await BillingRecord.findOne({ _id: req.params.recordId, user: req.user._id });
    if (!record) return missing(res);
    res.json({ record: billingJson(record), seller: record.sellerSnapshot, customer: record.customerSnapshot });
  });

  router.get("/me/downloads", auth, async (req, res) => {
    const paging = pagination(req, res); if (!paging) return;
    await recoverExpiredReservations(req.user._id);
    const [items, total, quota] = await Promise.all([
      Download.find({ user: req.user._id }).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit).populate("video", "name thumbnailFile videoSize"),
      Download.countDocuments({ user: req.user._id }),
      quotaJson(req.user),
    ]);
    res.json({ items: items.map(downloadJson), total, page: paging.page, limit: paging.limit, quota });
  });

  router.post("/videos/:videoId/downloads", guarded, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    await recoverExpiredReservations(req.user._id);
    const video = await Video.findById(req.params.videoId);
    if (!video) return missing(res);
    const content = await requireContentAccess(req, res, video);
    if (!content.allowed) return;
    const period = quotaPeriod(req.user, new Date(), subscriptionPlans);
    const features = effectiveFeatures(req.user, subscriptionPlans);
    if (video.accessLevel === "premium" && !features.premiumAccess) {
      await createDownloadLog(req, { video: video._id, plan: period.plan, status: "blocked", failureReason: "Premium subscription required" });
      return res.status(403).json({ error: "A paid subscription is required to download this premium video", code: "PREMIUM_REQUIRED" });
    }
    if (video.processingStatus !== "ready" || !video.renditions?.length) return res.status(409).json({ error: "This video is still being prepared for download", code: "VIDEO_PROCESSING" });
    const downloadRendition = [...video.renditions].filter(item => item.quality <= features.maxQuality).sort((a, b) => b.quality - a.quality)[0];
    if (!downloadRendition) return res.status(409).json({ error: "No permitted download quality is available" });
    const completed = await Download.findOne({ user: req.user._id, video: video._id, status: "completed" });
    if (completed) {
      await createDownloadLog(req, { video: video._id, download: completed._id, plan: period.plan, status: "blocked", failureReason: "Duplicate download" });
      return res.status(409).json({ error: "You have already downloaded this video.", code: "DUPLICATE_DOWNLOAD" });
    }
    const authorizationExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
    let download = await Download.findOne({ user: req.user._id, video: video._id }).sort({ updatedAt: -1 });
    if (download?.status === "pending" && download.quotaReserved && download.authorizationExpiresAt > new Date()) {
      const lock = await DownloadLock.findOne({ user: req.user._id, download: download._id, expiresAt: { $gt: new Date() } });
      if (lock) return res.json({ download: { ...downloadJson({ ...download.toObject(), video }), fileUrl: `/api/me/downloads/${download._id}/file` }, quota: await quotaJson(req.user), repeated: true });
    }
    if (download?.status === "downloading") {
      await createDownloadLog(req, { video: video._id, download: download._id, plan: period.plan, status: "blocked", failureReason: "Another download is already in progress" });
      return res.status(409).json({ error: "Another download is already in progress.", code: "DOWNLOAD_IN_PROGRESS" });
    }
    await DownloadLock.deleteOne({ user: req.user._id, expiresAt: { $lte: new Date() } });
    let lock;
    try {
      lock = await DownloadLock.create({ user: req.user._id, download: download?._id || null, expiresAt: authorizationExpiresAt });
    } catch (error) {
      if (error.code !== 11000) throw error;
      await createDownloadLog(req, { video: video._id, download: download?._id || null, plan: period.plan, status: "blocked", failureReason: "Concurrent download blocked" });
      return res.status(409).json({ error: "Only one download can run at a time across your devices.", code: "CONCURRENT_DOWNLOAD_BLOCKED" });
    }
    try {
      if (!download) {
        download = await Download.create({ user: req.user._id, video: video._id, periodKey: period.periodKey, plan: period.plan, fileSize: downloadRendition.fileSize || 0, status: "reserving", authorizationExpiresAt });
      } else {
        download = await Download.findByIdAndUpdate(download._id, { $set: { periodKey: period.periodKey, plan: period.plan, status: "reserving", quotaReserved: false, currentLog: null,
          authorizationExpiresAt, failureReason: "", fileSize: downloadRendition.fileSize || download.fileSize || 0 } }, { returnDocument: "after" });
      }
    } catch (error) {
      await DownloadLock.deleteOne({ _id: lock._id });
      throw error;
    }
    await DownloadLock.updateOne({ _id: lock._id }, { $set: { download: download._id } });
    let quota;
    try {
      await DownloadQuota.updateOne(
        { user: req.user._id, periodKey: period.periodKey },
        { $setOnInsert: { plan: period.plan, limit: period.limit, used: 0, periodEndsAt: period.periodEndsAt } },
        { upsert: true },
      );
      quota = await DownloadQuota.findOneAndUpdate(
        { user: req.user._id, periodKey: period.periodKey, used: { $lt: period.limit } },
        { $inc: { used: 1 } }, { returnDocument: "after" },
      );
    } catch (error) {
      if (error.code === 11000) {
        quota = await DownloadQuota.findOneAndUpdate(
          { user: req.user._id, periodKey: period.periodKey, used: { $lt: period.limit } },
          { $inc: { used: 1 } }, { returnDocument: "after" },
        );
      } else {
        await Promise.all([Download.updateOne({ _id: download._id }, { $set: { status: "failed", failureReason: "Quota service failed" } }), DownloadLock.deleteOne({ _id: lock._id })]);
        throw error;
      }
    }
    if (!quota) {
      await Promise.all([
        Download.updateOne({ _id: download._id }, { $set: { quotaReserved: false, status: "failed", failureReason: "Download quota reached" } }),
        DownloadLock.deleteOne({ _id: lock._id }),
        createDownloadLog(req, { video: video._id, download: download._id, plan: period.plan, status: "blocked", failureReason: "Download quota reached" }),
      ]);
      return res.status(429).json({ error: "Download quota reached", code: "DOWNLOAD_QUOTA_REACHED", quota: await quotaJson(req.user) });
    }
    await Download.updateOne({ _id: download._id }, { $set: { quotaReserved: true } });
    download.quotaReserved = true;
    let log;
    try {
      log = await createDownloadLog(req, { video: video._id, download: download._id, plan: period.plan, status: "authorized" });
    } catch (error) {
      await releaseReservation(download, "Could not create the required audit log");
      throw error;
    }
    download = await Download.findByIdAndUpdate(download._id, { $set: {
      quotaReserved: true, status: "pending", currentLog: log._id,
      authorizationExpiresAt, failureReason: "", fileSize: downloadRendition.fileSize || download.fileSize || 0,
    } }, { returnDocument: "after" });
    res.status(201).json({ download: { ...downloadJson({ ...download.toObject(), video }), fileUrl: `/api/me/downloads/${download._id}/file` }, quota: await quotaJson(req.user) });
  });

  router.get("/me/downloads/:downloadId/file", auth, async (req, res, next) => {
    if (!idIsValid(req.params.downloadId)) return bad(res, "Invalid download ID");
    const now = new Date();
    const download = await Download.findOneAndUpdate(
      { _id: req.params.downloadId, user: req.user._id, status: "pending", quotaReserved: true, authorizationExpiresAt: { $gt: now } },
      { $set: { status: "downloading" } }, { returnDocument: "after" },
    );
    if (!download) {
      const existing = await Download.findOne({ _id: req.params.downloadId, user: req.user._id });
      if (!existing) return missing(res);
      const reason = existing.status === "completed" ? "Duplicate download" : existing.status === "downloading" ? "Repeated download request" : "Download link expired";
      await createDownloadLog(req, { video: existing.video, download: existing._id, plan: existing.plan, status: "blocked", failureReason: reason });
      return res.status(existing.status === "completed" || existing.status === "downloading" ? 409 : 410).json({ error: reason });
    }
    const entitledVideo = await Video.findById(download.video);
    if (!entitledVideo) { await releaseReservation(download, "Video is unavailable"); return missing(res); }
    const content = await requireContentAccess(req, res, entitledVideo);
    if (!content.allowed) { await releaseReservation(download, "Playback entitlement changed"); return; }
    const lock = await DownloadLock.findOne({ user: req.user._id, download: download._id, expiresAt: { $gt: now } });
    if (!lock) {
      await releaseReservation(download, "Download authorization expired");
      return res.status(410).json({ error: "Download authorization expired" });
    }
    const transferExpiresAt = new Date(Date.now() + 6 * 60 * 60 * 1000);
    await Promise.all([
      DownloadLock.updateOne({ _id: lock._id }, { $set: { expiresAt: transferExpiresAt } }),
      Download.updateOne({ _id: download._id }, { $set: { authorizationExpiresAt: transferExpiresAt } }),
    ]);
    const video = await Video.findById(download.video);
    if (!video) { await releaseReservation(download, "Video unavailable"); return missing(res); }
    await DownloadLog.updateOne({ _id: download.currentLog }, { $set: { status: "downloading", ...clientMetadata(req) } });
    const features = effectiveFeatures(req.user, subscriptionPlans);
    const rendition = [...(video.renditions || [])].filter(item => item.quality <= features.maxQuality).sort((a, b) => b.quality - a.quality)[0];
    if (!rendition) { await releaseReservation(download, "No permitted download quality is available"); return res.status(409).json({ error: "No permitted download quality is available" }); }
    const filePath = path.join(config.uploadDir, "media", rendition.downloadFile);
    let fileSize = rendition.fileSize || download.fileSize || 0;
    if (!fileSize) {
      try { const metadata = await storedMetadata(config, storageKey("media", rendition.downloadFile), filePath); if (!metadata) throw Object.assign(new Error("Video file unavailable"), { status: 404 }); fileSize = metadata.size; } catch (error) { await releaseReservation(download, "Video file unavailable"); return next(error); }
      await Promise.all([Video.updateOne({ _id: video._id }, { $set: { videoSize: fileSize } }), Download.updateOne({ _id: download._id }, { $set: { fileSize } })]);
    }
    const extension = ".mp4";
    const filename = `${video.name.replace(/[^a-z0-9 _-]/gi, "").trim() || "video"}${extension}`;
    res.once("finish", () => {
      const completedAt = new Date();
      Promise.all([
        Download.updateOne({ _id: download._id }, { $set: { status: "completed", downloadedAt: completedAt, fileSize, failureReason: "" } }),
        DownloadLog.updateOne({ _id: download.currentLog }, { $set: { status: "completed", completedAt, failureReason: "" } }),
        DownloadLock.deleteOne({ user: req.user._id, download: download._id }),
      ]).catch(console.error);
    });
    res.once("close", () => { if (!res.writableFinished) releaseReservation(download, "Download interrupted").catch(console.error); });
    return sendStoredFile({ config, key: storageKey("media", rendition.downloadFile), localPath: filePath, req, res, next, contentType: "video/mp4", downloadName: filename });
  });

  router.put("/videos/:videoId/reaction", guarded, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    if (!["like", "dislike"].includes(req.body?.type)) return bad(res, "Reaction must be like or dislike");
    if (!await Video.exists({ _id: req.params.videoId })) return missing(res);
    const filter = { user: req.user._id, video: req.params.videoId };
    try {
      await Reaction.updateOne(filter, { $set: { type: req.body.type } }, { upsert: true });
    } catch (error) {
      if (error.code !== 11000) throw error;
      await Reaction.updateOne(filter, { $set: { type: req.body.type } });
    }
    res.json({ reaction: req.body.type });
  });

  router.delete("/videos/:videoId/reaction", guarded, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    if (!await Video.exists({ _id: req.params.videoId })) return missing(res);
    await Reaction.deleteOne({ user: req.user._id, video: req.params.videoId });
    res.sendStatus(204);
  });

  router.get("/users", async (req, res) => {
    const query = clean(req.query.query).replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9_]{1,30}$/.test(query)) return bad(res, "Invalid username search");
    const users = await User.find({ username: { $regex: `^${query}` } }).select("_id username name picture").limit(8);
    res.json({ items: users.map(user => ({ id: String(user._id), username: user.username, name: user.name, picture: user.picture })) });
  });

  router.get("/videos/:videoId/comments", async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const paging = pagination(req, res);
    if (!paging) return;
    const sort = req.query.sort || "newest";
    if (!["newest", "oldest", "most_liked", "most_relevant"].includes(sort)) return bad(res, "Invalid comment sort");
    if (!await Video.exists({ _id: req.params.videoId })) return missing(res);
    const filter = { video: req.params.videoId, parentComment: null };
    const [result, total] = await Promise.all([
      listComments({ videoId: req.params.videoId, sort, ...paging, userId: req.user?._id }),
      Comment.countDocuments(filter),
    ]);
    res.json({ ...result, total });
  });

  router.post("/videos/:videoId/comments", guarded, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const text = clean(req.body?.text);
    if (!text || text.length > 2000) return bad(res, "Invalid comment text");
    if (!await Video.exists({ _id: req.params.videoId })) return missing(res);
    if (await resumeSubmission(req, res, "comment_created", { text, videoId: req.params.videoId })) return;
    if (!await protectComment(req, res, config, { text })) return;
    const mentionedUsers = await resolveMentions(text);
    let operation = null, newCommentId = new mongoose.Types.ObjectId();
    if (config.recaptchaSiteKey !== undefined) {
      if (req.body?.requestId && !/^[0-9a-f-]{36}$/i.test(req.body.requestId)) return bad(res, "Invalid request ID");
      const begun = await beginOperation({ actor: req.user._id, kind: "comment_created", comment: newCommentId, requestId: req.body?.requestId, payload: { text, videoId: req.params.videoId } });
      if (begun.error) return res.status(409).json({ error: begun.error });
      operation = begun.operation;
      newCommentId = operation.comment;
      if (begun.existing && (operation.state === "pending" || operation.state === "applied")) {
        const existing = await Comment.findById(newCommentId);
        if (existing) {
          await finishOperation(operation, "comment_created", { text, version: 0 });
          return res.status(200).json({ comment: serializeComment({ ...existing.toObject(), user: req.user }) });
        }
        return res.status(409).json({ error: "Request is processing. Retry shortly" });
      }
      if (operation.state === "complete") {
        const existing = await Comment.findById(newCommentId);
        return res.status(200).json({ comment: serializeComment({ ...existing.toObject(), user: req.user }) });
      }
    }
    const comment = await Comment.create({ _id: newCommentId, lastOperationId: operation?.operationId || "", user: req.user._id, video: req.params.videoId, text, normalizedText: normalizeText(text), mentions: mentionedUsers.map(user => user._id), mentionHandles: mentionedUsers.map(user => user.username) });
    if (operation) await finishOperation(operation, "comment_created", { text, version: 0 });
    res.status(201).json({ comment: serializeComment({ ...comment.toObject(), user: req.user }, { mentions: mentionedUsers }) });
  });

  router.get("/comments/:commentId/replies", async (req, res) => {
    if (!idIsValid(req.params.commentId)) return bad(res, "Invalid comment ID");
    const paging = pagination(req, res);
    if (!paging) return;
    const parent = await Comment.findById(req.params.commentId);
    if (!parent) return missing(res);
    const rootId = parent.parentComment || parent._id;
    const [result, total] = await Promise.all([
      listComments({ videoId: String(parent.video), parentCommentId: String(rootId), sort: "oldest", ...paging, userId: req.user?._id }),
      Comment.countDocuments({ video: parent.video, parentComment: rootId }),
    ]);
    res.json({ ...result, total });
  });

  router.post("/comments/:commentId/replies", guarded, async (req, res) => {
    if (!idIsValid(req.params.commentId)) return bad(res, "Invalid comment ID");
    const text = clean(req.body?.text);
    if (!text || text.length > 2000) return bad(res, "Invalid comment text");
    const parent = await Comment.findById(req.params.commentId);
    if (!parent) return missing(res);
    const rootId = parent.parentComment || parent._id;
    if (await resumeSubmission(req, res, "reply_created", { text, parentId: String(rootId) })) return;
    if (parent.moderationStatus === "hidden") return res.status(409).json({ error: "Cannot reply to a hidden comment" });
    if (!await protectComment(req, res, config, { text })) return;
    const mentionedUsers = await resolveMentions(text);
    let operation = null, newReplyId = new mongoose.Types.ObjectId();
    if (config.recaptchaSiteKey !== undefined) {
      if (req.body?.requestId && !/^[0-9a-f-]{36}$/i.test(req.body.requestId)) return bad(res, "Invalid request ID");
      const begun = await beginOperation({ actor: req.user._id, kind: "reply_created", comment: newReplyId, requestId: req.body?.requestId, payload: { text, parentId: String(rootId) } });
      if (begun.error) return res.status(409).json({ error: begun.error });
      operation = begun.operation;
      newReplyId = operation.comment;
      if (begun.existing && (operation.state === "pending" || operation.state === "applied")) {
        const existing = await Comment.findById(newReplyId);
        if (existing) {
          await finishOperation(operation, "reply_created", { text, version: 0 });
          return res.status(200).json({ comment: serializeComment({ ...existing.toObject(), user: req.user }) });
        }
        return res.status(409).json({ error: "Request is processing. Retry shortly" });
      }
      if (operation.state === "complete") {
        const existing = await Comment.findById(newReplyId);
        return res.status(200).json({ comment: serializeComment({ ...existing.toObject(), user: req.user }) });
      }
    }
    const reply = await Comment.create({ _id: newReplyId, lastOperationId: operation?.operationId || "", user: req.user._id, video: parent.video, parentComment: rootId, text, normalizedText: normalizeText(text), mentions: mentionedUsers.map(user => user._id), mentionHandles: mentionedUsers.map(user => user.username) });
    if (operation) await finishOperation(operation, "reply_created", { text, version: 0 });
    res.status(201).json({ comment: serializeComment({ ...reply.toObject(), user: req.user }, { mentions: mentionedUsers }) });
  });

  router.patch("/comments/:commentId", guarded, async (req, res) => {
    if (!idIsValid(req.params.commentId)) return bad(res, "Invalid comment ID");
    if (!Number.isSafeInteger(req.body?.version) || req.body.version < 0) return bad(res, "Current comment version is required");
    const text = clean(req.body?.text);
    if (!text || text.length > 2000) return bad(res, "Invalid comment text");
    const comment = await Comment.findById(req.params.commentId);
    if (!comment) return missing(res);
    if (!comment.user.equals(req.user._id)) return res.status(403).json({ error: "Not your comment" });
    if (comment.deletedAt) return res.status(409).json({ error: "Comment is deleted" });
    if (comment.moderationStatus === "hidden") return res.status(409).json({ error: "Comment is hidden" });
    const cutoff = new Date(Date.now() - COMMENT_EDIT_WINDOW_MS);
    if (comment.createdAt <= cutoff) return res.status(403).json({ error: "The 15-minute edit window has expired" });
    if (!await protectComment(req, res, config, { text, excludeId: comment._id, action: "comment_edit" })) return;
    const mentionedUsers = await resolveMentions(text);
    const editedAt = new Date();
    const editBegin = config.recaptchaSiteKey === undefined ? null : await beginOperation({ actor: req.user._id, kind: "comment_edited", comment: comment._id, requestId: req.body?.requestId, payload: { before: comment.text, after: text, version: req.body.version } });
    if (editBegin?.error) return res.status(409).json({ error: editBegin.error });
    const operation = editBegin?.operation || null;
    const updated = await Comment.findOneAndUpdate(
      { _id: comment._id, user: req.user._id, deletedAt: null, version: req.body.version, createdAt: { $gt: cutoff }, moderationStatus: { $ne: "hidden" } },
      { $set: { text, normalizedText: normalizeText(text), mentions: mentionedUsers.map(user => user._id), mentionHandles: mentionedUsers.map(user => user.username), editedAt, lastOperationId: operation?.operationId || "" },
        $inc: { version: 1 }, $push: { history: { operationId: operation?.operationId || "", action: "edit", text: comment.text, mentions: comment.mentions || [], mentionHandles: comment.mentionHandles || [], changedAt: editedAt, version: comment.version ?? 0 } } },
      { returnDocument: "after" },
    );
    if (!updated) return res.status(409).json({ error: "Comment changed. Refresh and try again" });
    if (operation) await finishOperation(operation, "comment_edited", { before: comment.text, after: text, version: updated.version });
    res.json({ comment: serializeComment({ ...updated.toObject(), user: req.user }, { mentions: mentionedUsers }) });
  });

  router.delete("/comments/:commentId", guarded, async (req, res) => {
    if (!idIsValid(req.params.commentId)) return bad(res, "Invalid comment ID");
    if (!Number.isSafeInteger(req.body?.version) || req.body.version < 0) return bad(res, "Current comment version is required");
    const comment = await Comment.findById(req.params.commentId);
    if (!comment) return missing(res);
    if (!comment.user.equals(req.user._id)) return res.status(403).json({ error: "Not your comment" });
    if (comment.deletedAt) return res.status(409).json({ error: "Comment changed. Refresh and try again" });
    const cutoff = new Date(Date.now() - COMMENT_EDIT_WINDOW_MS);
    if (comment.createdAt <= cutoff) return res.status(403).json({ error: "The 15-minute delete window has expired" });
    const deleteBegin = config.recaptchaSiteKey === undefined ? null : await beginOperation({ actor: req.user._id, kind: "comment_deleted", comment: comment._id, requestId: req.body?.requestId, payload: { text: comment.text, version: req.body.version } });
    if (deleteBegin?.error) return res.status(409).json({ error: deleteBegin.error });
    const operation = deleteBegin?.operation || null;
    const result = await Comment.updateOne(
      { _id: comment._id, user: req.user._id, deletedAt: null, version: req.body.version, createdAt: { $gt: cutoff } },
      { $set: { text: "", normalizedText: "", mentions: [], mentionHandles: [], deletedAt: new Date(), lastOperationId: operation?.operationId || "" }, $inc: { version: 1 },
        $push: { history: { operationId: operation?.operationId || "", action: "delete", text: comment.text, mentions: comment.mentions || [], mentionHandles: comment.mentionHandles || [], changedAt: new Date(), version: comment.version ?? 0 } } },
    );
    if (!result.modifiedCount) return res.status(409).json({ error: "Comment changed. Refresh and try again" });
    if (operation) await finishOperation(operation, "comment_deleted", { text: comment.text, version: comment.version });
    res.sendStatus(204);
  });

  router.put("/comments/:commentId/reaction", guarded, async (req, res) => {
    if (!idIsValid(req.params.commentId)) return bad(res, "Invalid comment ID");
    if (!["like", "dislike"].includes(req.body?.type)) return bad(res, "Reaction must be like or dislike");
    const comment = await Comment.findById(req.params.commentId);
    if (!comment) return missing(res);
    if (comment.deletedAt || comment.moderationStatus === "hidden") return res.status(409).json({ error: "Comment is unavailable" });
    const filter = { user: req.user._id, comment: comment._id };
    try {
      await CommentReaction.updateOne(filter, { $set: { type: req.body.type } }, { upsert: true });
    } catch (error) {
      if (error.code !== 11000) throw error;
      await CommentReaction.updateOne(filter, { $set: { type: req.body.type } });
    }
    res.json({ reaction: req.body.type });
  });

  router.delete("/comments/:commentId/reaction", guarded, async (req, res) => {
    if (!idIsValid(req.params.commentId)) return bad(res, "Invalid comment ID");
    if (!await Comment.exists({ _id: req.params.commentId })) return missing(res);
    await CommentReaction.deleteOne({ user: req.user._id, comment: req.params.commentId });
    res.sendStatus(204);
  });

  router.post("/comments/:commentId/reports", guarded, async (req, res) => {
    if (!idIsValid(req.params.commentId)) return bad(res, "Invalid comment ID");
    if (!["inappropriate", "spam", "harassment", "offensive_content"].includes(req.body?.reason)) return bad(res, "Invalid report reason");
    const comment = await Comment.findById(req.params.commentId);
    if (!comment) return missing(res);
    if (comment.deletedAt || comment.moderationStatus === "hidden") return res.status(409).json({ error: "Comment is unavailable" });
    if (comment.user.equals(req.user._id)) return bad(res, "Cannot report your own comment");
    const filter = { comment: comment._id, reporter: req.user._id };
    const existing = await CommentReport.findOne(filter);
    if (existing) return res.json({ report: { id: String(existing._id), reason: existing.reason, status: existing.status }, duplicate: true });
    try {
      const reportId = new mongoose.Types.ObjectId();
      const begun = config.recaptchaSiteKey === undefined ? null : await beginOperation({ actor: req.user._id, kind: "comment_reported", comment: comment._id, payload: { reportId: String(reportId), text: comment.text, version: comment.version, reason: req.body.reason } });
      const report = await CommentReport.create({ ...(begun ? { _id: reportId } : {}), ...filter, reason: req.body.reason, textSnapshot: comment.text, versionSnapshot: comment.version });
      if (begun) await finishOperation(begun.operation, "comment_reported", { text: comment.text, version: comment.version, reason: report.reason });
      return res.status(201).json({ report: { id: String(report._id), reason: report.reason, status: report.status }, duplicate: false });
    } catch (error) {
      if (error.code !== 11000) throw error;
      const report = await CommentReport.findOne(filter);
      return res.json({ report: { id: String(report._id), reason: report.reason, status: report.status }, duplicate: true });
    }
  });

  router.get("/admin/reports", administrator, async (req, res) => {
    const paging = pagination(req, res);
    if (!paging) return;
    const status = req.query.status || "pending";
    if (!["pending", "dismissed", "hidden", "all"].includes(status)) return bad(res, "Invalid report status");
    const filter = status === "all" ? {} : { status };
    const [items, total] = await Promise.all([
      CommentReport.find(filter).sort({ createdAt: 1, _id: 1 }).skip(paging.skip).limit(paging.limit).lean(),
      CommentReport.countDocuments(filter),
    ]);
    res.json({ items, total, page: paging.page, limit: paging.limit });
  });

  router.get("/admin/comments/:commentId/history", administrator, async (req, res) => {
    if (!idIsValid(req.params.commentId)) return bad(res, "Invalid comment ID");
    const [comment, reports] = await Promise.all([
      Comment.findById(req.params.commentId).lean(), CommentReport.find({ comment: req.params.commentId }).sort({ createdAt: 1 }).lean(),
    ]);
    if (!comment) return missing(res);
    res.json({ comment, reports });
  });

  router.patch("/admin/reports/:reportId", adminWrite, async (req, res) => {
    if (!idIsValid(req.params.reportId)) return bad(res, "Invalid report ID");
    if (!["dismiss", "hide", "pass", "delete"].includes(req.body?.action)) return bad(res, "Invalid review action");
    const report = await CommentReport.findById(req.params.reportId);
    if (!report) return missing(res);
    if (report.status !== "pending") {
      if (report.status === "hidden" && req.body.action === "hide") return res.json({ report });
      return res.status(409).json({ error: "Report already reviewed" });
    }
    const currentComment = await Comment.findById(report.comment);
    if ((!currentComment || currentComment.deletedAt) && ["hide", "delete"].includes(req.body.action)) return res.status(409).json({ error: "Comment unavailable" });
    if (req.body?.version !== undefined && req.body.version !== currentComment?.version) return res.status(409).json({ error: "Comment changed. Refresh before reviewing" });
    if (report.versionSnapshot != null && currentComment && currentComment.version !== report.versionSnapshot && ["delete", "hide"].includes(req.body.action) && req.body.version !== currentComment.version)
      return res.status(409).json({ error: "Comment changed. Inspect its current version before deleting" });
    const operation = config.recaptchaSiteKey === undefined ? null : (await beginOperation({ actor: req.user._id, kind: "report_reviewed", comment: report.comment, payload: { reportId: String(report._id), action: req.body.action, text: report.textSnapshot || "", version: report.versionSnapshot } })).operation;
    const reviewedAt = new Date();
    const decision = req.body.action === "delete" ? "hide" : req.body.action === "pass" ? "dismiss" : req.body.action;
    const reviewed = await CommentReport.findOneAndUpdate(
      { _id: report._id, status: "pending" },
      { $set: { status: decision === "hide" ? "hidden" : "dismissed", reviewedBy: req.user._id, reviewedAt, lastOperationId: operation?.operationId || "" } },
      { returnDocument: "after" },
    );
    if (!reviewed) return res.status(409).json({ error: "Report already reviewed" });
    if (decision === "hide") await ensureCommentHidden(reviewed);
    if (operation) await finishOperation(operation, "report_reviewed", { reportId: String(report._id), action: req.body.action, text: report.textSnapshot || "", version: report.versionSnapshot });
    res.json({ report: reviewed });
  });

  router.post("/admin/comments/:commentId/restore", adminWrite, async (req, res) => {
    if (!idIsValid(req.params.commentId)) return bad(res, "Invalid comment ID");
    const begun = config.recaptchaSiteKey === undefined ? null : await beginOperation({ actor: req.user._id, kind: "comment_restored", comment: req.params.commentId, payload: { commentId: req.params.commentId } });
    const result = await Comment.updateOne({ _id: req.params.commentId, moderationStatus: "hidden", deletedAt: null },
      { $set: { moderationStatus: "visible" }, $push: { moderationHistory: { operationId: begun?.operation.operationId || "", action: "restore", administrator: req.user._id, at: new Date() } } });
    if (!result.modifiedCount) return res.status(409).json({ error: "Comment is not hidden" });
    if (begun) await finishOperation(begun.operation, "comment_restored");
    res.json({ restored: true });
  });

  router.get("/me/watch-later", auth, async (req, res) => {
    const paging = pagination(req, res);
    if (!paging) return;
    const filter = { user: req.user._id };
    const [entries, total] = await Promise.all([
      WatchLater.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit).populate({ path: "video", populate: { path: "channel", populate: { path: "owner", select: "picture googlePicture" } } }),
      WatchLater.countDocuments(filter),
    ]);
    res.json({ items: entries.filter(entry => entry.video?.channel).map(entry => ({ savedAt: entry.createdAt, video: videoJson(entry.video) })), page: paging.page, limit: paging.limit, total });
  });

  router.put("/me/watch-later/:videoId", guarded, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    if (!await Video.exists({ _id: req.params.videoId })) return missing(res);
    try {
      await WatchLater.updateOne({ user: req.user._id, video: req.params.videoId }, { $setOnInsert: { user: req.user._id, video: req.params.videoId } }, { upsert: true });
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    res.json({ saved: true });
  });

  router.delete("/me/watch-later/:videoId", guarded, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    if (!await Video.exists({ _id: req.params.videoId })) return missing(res);
    await WatchLater.deleteOne({ user: req.user._id, video: req.params.videoId });
    res.sendStatus(204);
  });

  router.get("/comment-services", (req, res) => res.json({
    recaptchaSiteKey: config.recaptchaSiteKey || "",
    captchaAvailable: Boolean(config.recaptchaSiteKey && config.recaptchaSecretKey),
    translationAvailable: Boolean(config.libreTranslateUrl), linkCheckAvailable: true,
  }));

  router.post("/comments/:commentId/translate", guarded, async (req, res) => {
    if (!idIsValid(req.params.commentId)) return bad(res, "Invalid comment ID");
    const result = await translateComment(config, req.user, req.params.commentId, req.body?.target || req.user.preferredLanguage || req.user.inferredLanguage || "en");
    if (result.error) {
      if (result.retryAfterSeconds) res.set("Retry-After", String(result.retryAfterSeconds));
      return res.status(result.status).json(result);
    }
    res.json(result);
  });

  router.post("/translations/:translationId/reports", guarded, async (req, res) => {
    if (!idIsValid(req.params.translationId)) return bad(res, "Invalid translation ID");
    const translation = await CommentTranslation.findById(req.params.translationId);
    if (!translation) return missing(res);
    const comment = await Comment.findById(translation.comment);
    if (!comment || comment.deletedAt || comment.moderationStatus === "hidden" || comment.version !== translation.version) return res.status(409).json({ error: "Translation is no longer current" });
    const feedback = typeof req.body?.feedback === "string" ? req.body.feedback.trim().slice(0, 1000) : "";
    const filter = { translation: translation._id, reporter: req.user._id };
    let report = await TranslationReport.findOne(filter);
    if (report) return res.json({ report, duplicate: true });
    try {
      const reportId = new mongoose.Types.ObjectId();
      const begun = await beginOperation({ actor: req.user._id, kind: "translation_reported", comment: comment._id,
        payload: { reportId: String(reportId), translationId: String(translation._id), version: translation.version, target: translation.target, feedback } });
      report = await TranslationReport.create({ _id: reportId, ...filter, comment: comment._id, commentVersion: translation.version, target: translation.target, feedback });
      await finishOperation(begun.operation, "translation_reported", { translationId: String(translation._id), version: translation.version, target: translation.target, feedback });
    } catch (error) {
      if (error.code !== 11000) throw error;
      report = await TranslationReport.findOne(filter);
      return res.json({ report, duplicate: true });
    }
    res.status(201).json({ report, duplicate: false });
  });

  router.get("/admin/translation-reports", administrator, async (req, res) => {
    const paging = pagination(req, res); if (!paging) return;
    const status = req.query.status || "pending";
    if (!["pending", "dismissed", "corrected", "all"].includes(status)) return bad(res, "Invalid status");
    const filter = status === "all" ? {} : { status };
    const [items, total] = await Promise.all([
      TranslationReport.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit).populate("translation").lean(),
      TranslationReport.countDocuments(filter),
    ]);
    res.json({ items, total, page: paging.page, limit: paging.limit });
  });

  router.patch("/admin/translation-reports/:reportId", adminWrite, async (req, res) => {
    if (!idIsValid(req.params.reportId)) return bad(res, "Invalid report ID");
    const action = req.body?.action, correction = typeof req.body?.correction === "string" ? req.body.correction.trim() : "";
    if (!["dismiss", "correct"].includes(action) || action === "correct" && (!correction || correction.length > 4000)) return bad(res, "Invalid decision");
    const report = await TranslationReport.findById(req.params.reportId);
    if (!report) return missing(res);
    if (report.status !== "pending") return res.status(409).json({ error: "Report already reviewed" });
    const translation = await CommentTranslation.findById(report.translation);
    if (!translation) return missing(res);
    const begun = await beginOperation({ actor: req.user._id, kind: "translation_reviewed", comment: report.comment,
      payload: { reportId: String(report._id), translationId: String(translation._id), action, correction } });
    if (begun.error) return res.status(409).json({ error: begun.error });
    const operation = begun.operation;
    const reviewed = await TranslationReport.findOneAndUpdate({ _id: report._id, status: "pending" }, { $set: { status: action === "correct" ? "corrected" : "dismissed", reviewedBy: req.user._id, reviewedAt: new Date(), lastOperationId: operation.operationId } }, { returnDocument: "after" });
    if (!reviewed) return res.status(409).json({ error: "Report already reviewed" });
    if (action === "correct") await CommentTranslation.updateOne({ _id: translation._id }, { $set: { correction, correctedBy: req.user._id, correctedAt: new Date() } });
    await finishOperation(operation, "translation_reviewed", { previous: translation.machineText || translation.googleText, correction: action === "correct" ? correction : "", reportId: String(report._id) });
    res.json({ report: reviewed });
  });

  router.get("/admin/events", administrator, async (req, res) => {
    const paging = pagination(req, res); if (!paging) return;
    const kind = typeof req.query.kind === "string" ? req.query.kind : "all";
    const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    const escaped = query.replace(/[^a-zA-Z0-9 _-]/g, "");
    const filter = { ...(kind === "all" ? {} : { kind }), ...(query ? { $or: [{ kind: { $regex: escaped, $options: "i" } }, { reason: { $regex: escaped, $options: "i" } }, ...(idIsValid(query) ? [{ comment: query }] : [])] } : {}) };
    const [items, total] = await Promise.all([
      AdminEvent.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit).lean(),
      AdminEvent.countDocuments(filter),
    ]);
    res.json({ items, total, page: paging.page, limit: paging.limit });
  });

  router.get("/admin/download-logs", administrator, async (req, res) => {
    const paging = pagination(req, res); if (!paging) return;
    const status = typeof req.query.status === "string" ? req.query.status : "all";
    if (!["all", "authorized", "downloading", "completed", "failed", "blocked"].includes(status)) return bad(res, "Invalid download status");
    const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (query.length > 100) return bad(res, "Search is too long");
    const filter = { ...(status === "all" ? {} : { status }) };
    if (query && idIsValid(query)) filter.$or = [{ user: query }, { video: query }, { download: query }];
    else if (query) filter.$or = ["ipAddress", "deviceInformation", "browser", "subscriptionPlan", "failureReason"].map(field => ({ [field]: { $regex: query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } }));
    const [logs, total] = await Promise.all([
      DownloadLog.find(filter).sort({ timestamp: -1, _id: -1 }).skip(paging.skip).limit(paging.limit)
        .populate("user", "username name email").populate("video", "name").lean(),
      DownloadLog.countDocuments(filter),
    ]);
    const items = logs.map(log => ({
      id: String(log._id), userId: log.userId, videoId: log.videoId,
      username: log.user?.username || "", userName: log.user?.name || "", email: log.user?.email || "",
      videoTitle: log.video?.name || "", timestamp: log.timestamp, completedAt: log.completedAt,
      ipAddress: log.ipAddress, deviceInformation: log.deviceInformation, browser: log.browser,
      subscriptionPlan: log.subscriptionPlan, status: log.status, failureReason: log.failureReason,
    }));
    res.json({ items, total, page: paging.page, limit: paging.limit });
  });

  router.patch("/admin/videos/:videoId/access", adminWrite, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    if (!["public", "premium"].includes(req.body?.accessLevel)) return bad(res, "Access level must be public or premium");
    const video = await Video.findByIdAndUpdate(req.params.videoId, { $set: { accessLevel: req.body.accessLevel } }, { returnDocument: "after" }).populate({ path: "channel", populate: { path: "owner", select: "picture googlePicture" } });
    if (!video) return missing(res);
    res.json({ video: videoJson(video) });
  });

  router.patch("/admin/videos/:videoId/release", adminWrite, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    let schedule;
    try { schedule = releaseSchedule(req.body); } catch (error) { return res.status(error.status || 400).json({ error: error.message }); }
    const video = await Video.findByIdAndUpdate(req.params.videoId, { $set: schedule }, { returnDocument: "after" }).populate({ path: "channel", populate: { path: "owner", select: "picture googlePicture" } });
    if (!video) return missing(res);
    res.json({ video: videoJson(video) });
  });

  router.get("/admin/courses", administrator, async (req, res) => {
    const items = await Course.find().sort({ updatedAt: -1 }).limit(200)
      .populate({ path: "channel", populate: { path: "owner", select: "picture googlePicture" } }).populate({ path: "lessons.video", populate: { path: "channel", populate: { path: "owner", select: "picture googlePicture" } } });
    res.json({ items: items.map(courseJson) });
  });

  router.patch("/admin/courses/:courseId", adminWrite, async (req, res) => {
    if (!idIsValid(req.params.courseId) || !["draft", "published"].includes(req.body?.status)) return bad(res, "Choose draft or published status");
    const course = await Course.findByIdAndUpdate(req.params.courseId, { $set: { status: req.body.status } }, { returnDocument: "after" })
      .populate({ path: "channel", populate: { path: "owner", select: "picture googlePicture" } }).populate({ path: "lessons.video", populate: { path: "channel", populate: { path: "owner", select: "picture googlePicture" } } });
    if (!course) return missing(res);
    res.json({ course: courseJson(course) });
  });

  router.get("/admin/advertisements", administrator, async (req, res) => {
    const items = await Advertisement.find().sort({ createdAt: -1 }).limit(200);
    res.json({ items: items.map(item => ({ id: String(item._id), title: item.title, durationSeconds: item.durationSeconds, active: item.active, createdAt: item.createdAt })) });
  });

  router.post("/admin/advertisements", ...adminWrite, (req, res, next) => uploadAdvertisement(req, res, error => error ? next(error) : next()), async (req, res) => {
    if (!req.file || !clean(req.body?.title)) { if (req.file) await rm(req.file.path, { force: true }); return bad(res, "Advertisement title and video are required"); }
    let destination = "";
    let storedAdvertisement = "";
    try {
      const detected = await detectFile(req.file.path);
      if (!detected || !["video/mp4", "video/webm"].includes(detected.mime) || detected.mime !== req.file.mimetype) return res.status(415).json({ error: "Advertisement media does not match its file type" });
      const durationSeconds = await probeVideoDuration(config, req.file.path);
      if (durationSeconds > 30) return res.status(413).json({ error: "Advertisements must be 30 seconds or shorter" });
      const videoFile = `${randomUUID()}${detected.ext}`;
      destination = path.join(config.uploadDir, "ads", videoFile);
      await rename(req.file.path, destination);
      storedAdvertisement = storageKey("ads", videoFile);
      await putFile(config, storedAdvertisement, destination, detected.mime);
      const item = await Advertisement.create({ title: clean(req.body.title), videoFile, mimeType: detected.mime, durationSeconds, active: false, createdBy: req.user._id });
      res.status(201).json({ advertisement: { id: String(item._id), title: item.title, durationSeconds: item.durationSeconds, active: item.active, createdAt: item.createdAt } });
    } finally {
      await rm(req.file.path, { force: true });
      if (!res.headersSent) { if (destination) await rm(destination, { force: true }); if (storedAdvertisement) await deleteStored(config, storedAdvertisement); }
    }
  });

  router.patch("/admin/advertisements/:advertisementId", adminWrite, async (req, res) => {
    if (!idIsValid(req.params.advertisementId) || typeof req.body?.active !== "boolean") return bad(res, "Active must be true or false");
    if (req.body.active) await Advertisement.updateMany({ _id: { $ne: req.params.advertisementId } }, { $set: { active: false } });
    const item = await Advertisement.findByIdAndUpdate(req.params.advertisementId, { $set: { active: req.body.active } }, { returnDocument: "after" });
    if (!item) return missing(res);
    res.json({ advertisement: { id: String(item._id), title: item.title, durationSeconds: item.durationSeconds, active: item.active, createdAt: item.createdAt } });
  });

  router.get("/admin/media-metrics", administrator, (req, res) => res.json({ queue: mediaQueue.snapshot(), weight: "4:1 paid-to-free", bounded: true }));

  router.post("/admin/videos/:videoId/reprocess", adminWrite, async (req, res) => {
    if (!idIsValid(req.params.videoId)) return bad(res, "Invalid video ID");
    const video = await Video.findById(req.params.videoId);
    if (!video) return missing(res);
    await MediaJob.findOneAndUpdate(
      { video: video._id },
      { $set: { status: "pending", attempts: 0, error: "", lockedAt: null } },
      { upsert: true, returnDocument: "after" },
    );
    video.processingStatus = "pending";
    video.processingError = "";
    await video.save();
    await video.populate({ path: "channel", populate: { path: "owner", select: "picture googlePicture" } });
    res.status(202).json({ video: videoJson(video) });
  });

  router.get("/admin/subscription-logs", administrator, async (req, res) => {
    const paging = pagination(req, res); if (!paging) return;
    const status = typeof req.query.status === "string" ? req.query.status : "all";
    if (!["all", "created", "authorized", "paid", "failed", "refunded", "canceled"].includes(status)) return bad(res, "Invalid payment status");
    const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const filter = { ...(status === "all" ? {} : { status }) };
    if (query) filter.$or = ["invoiceNumber", "paymentId", "orderId", "providerSubscriptionId", "tier", "currency"].map(field => ({ [field]: { $regex: escaped, $options: "i" } }));
    if (query && idIsValid(query)) filter.$or.push({ user: query });
    const [records, total] = await Promise.all([
      BillingRecord.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit).populate("user", "name username email"),
      BillingRecord.countDocuments(filter),
    ]);
    res.json({ items: records.map(record => ({ ...billingJson(record), userId: String(record.user?._id || record.user), userName: record.user?.name || "", username: record.user?.username || "", email: record.user?.email || "" })), total, page: paging.page, limit: paging.limit });
  });

  router.get("/admin/services", administrator, (req, res) => res.json({
    captcha: Boolean(config.recaptchaSiteKey && config.recaptchaSecretKey), translation: Boolean(config.libreTranslateUrl),
    links: true, location: Boolean(config.ipinfoToken), administrators: config.adminEmails?.length || 0,
    billing: Boolean(config.billingEnabled), email: Boolean(config.resendApiKey && config.emailFrom),
  }));

  return router;
}
