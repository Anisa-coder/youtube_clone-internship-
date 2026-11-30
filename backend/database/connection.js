import mongoose from "mongoose";
import MongoStore from "connect-mongo";
import User from "../model/user.js";
import Channel from "../model/channel.js";
import Video from "../model/video.js";
import Reaction from "../model/reaction.js";
import Comment from "../model/comment.js";
import CommentReaction from "../model/comment-reaction.js";
import CommentReport from "../model/comment-report.js";
import WatchLater from "../model/watch-later.js";
import RateCounter from "../model/rate-counter.js";
import AdminEvent from "../model/admin-event.js";
import CommentTranslation from "../model/comment-translation.js";
import TranslationReport from "../model/translation-report.js";
import ModerationOperation from "../model/moderation-operation.js";
import Download from "../model/download.js";
import DownloadQuota from "../model/download-quota.js";
import DownloadLock from "../model/download-lock.js";
import DownloadLog from "../model/download-log.js";
import BillingRecord from "../model/billing-record.js";
import WebhookEvent from "../model/webhook-event.js";
import EmailOutbox from "../model/email-outbox.js";
import UsageCounter from "../model/usage-counter.js";
import MediaJob from "../model/media-job.js";
import Counter from "../model/counter.js";
import PlaybackSegment from "../model/playback-segment.js";
import LoginRecord from "../model/login-record.js";
import OtpChallenge from "../model/otp-challenge.js";
import TrustedDevice from "../model/trusted-device.js";
import AuthSession from "../model/auth-session.js";
import WatchProgress from "../model/watch-progress.js";

async function prepareOtpChallengeIndexes() {
  const collection = mongoose.connection.collection(OtpChallenge.collection.name);
  let indexes;
  try {
    indexes = await collection.indexes();
  } catch (error) {
    if (error.code === 26 || error.codeName === "NamespaceNotFound") return;
    throw error;
  }
  const expiresAtIndex = indexes.find(index => index.name === "expiresAt_1");
  if (!expiresAtIndex || Number(expiresAtIndex.expireAfterSeconds) === 24 * 60 * 60) return;
  try {
    await collection.dropIndex("expiresAt_1");
    console.log("Replaced the OTP challenge expiration index with a TTL index");
  } catch (error) {
    if (error.code !== 27 && error.codeName !== "IndexNotFound") throw error;
  }
}

export async function connectDatabase(config) {
  await mongoose.connect(config.mongoUri, { dbName: config.dbName });
  await prepareOtpChallengeIndexes();
  await User.updateMany({ username: { $exists: false } }, [
    { $set: { username: { $concat: ["user_", { $toString: "$_id" }] } } },
  ], { updatePipeline: true });
  await Comment.updateMany({ version: { $exists: false } }, { $set: { version: 0 } });
  await Video.updateMany({ accessLevel: { $exists: false } }, { $set: { accessLevel: "public", processingStatus: "pending" } });
  await Promise.all([User, Channel, Video, Reaction, Comment, CommentReaction, CommentReport, WatchLater, RateCounter, AdminEvent, CommentTranslation, TranslationReport, ModerationOperation, Download, DownloadQuota, DownloadLock, DownloadLog, BillingRecord, WebhookEvent, EmailOutbox, UsageCounter, MediaJob, Counter, PlaybackSegment, LoginRecord, OtpChallenge, TrustedDevice, AuthSession, WatchProgress].map(model => model.init()));
  console.log("MongoDB connected");

  const store = MongoStore.create({
    client: mongoose.connection.getClient(),
    dbName: config.dbName,
    collectionName: "sessions",
  });
  store.on("error", () => console.error("Session storage error"));

  return store;
}
