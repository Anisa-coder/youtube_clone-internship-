import path from "node:path";
import { adminEmails } from "./admins.js";
import { SUBSCRIPTION_PLANS, validateSubscriptionConfig } from "./subscriptions.js";

export function readConfig(env = process.env) {
  const required = [
    "MONGODB_URI",
    "SESSION_SECRET",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GOOGLE_REDIRECT_URI",
    "FRONTEND_URL",
  ];

  for (const name of required) {
    if (!env[name]) throw new Error(`Missing ${name} in .env`);
  }

  if (env.SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET needs at least 32 characters");
  }
  if (env.OTP_SECRET && env.OTP_SECRET.length < 32) {
    throw new Error("OTP_SECRET needs at least 32 characters");
  }

  const frontend = new URL(env.FRONTEND_URL);
  const backend = new URL(env.GOOGLE_REDIRECT_URI);
  const production = env.NODE_ENV === "production";

  if (production && (frontend.protocol !== "https:" || backend.protocol !== "https:")) {
    throw new Error("Use HTTPS in production");
  }

  const maxVideoMb = Number(env.MAX_VIDEO_MB || 500);
  const maxThumbnailMb = Number(env.MAX_THUMBNAIL_MB || 5);
  if (!Number.isSafeInteger(maxVideoMb) || maxVideoMb < 1 || !Number.isSafeInteger(maxThumbnailMb) || maxThumbnailMb < 1) {
    throw new Error("Upload limits must be positive whole megabytes");
  }

  const razorpayPlanIds = Object.fromEntries(["bronze", "silver", "gold"].map(tier => [tier, {
    monthly: env[`RAZORPAY_PLAN_${tier.toUpperCase()}_MONTHLY`] || env[`RAZORPAY_PLAN_${tier.toUpperCase()}`] || "",
    quarterly: env[`RAZORPAY_PLAN_${tier.toUpperCase()}_QUARTERLY`] || "",
    yearly: env[`RAZORPAY_PLAN_${tier.toUpperCase()}_YEARLY`] || "",
  }]));
  const billingEnabled = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && env.RAZORPAY_WEBHOOK_SECRET && Object.values(razorpayPlanIds).some(terms => Object.values(terms).some(Boolean)));
  const otpTtlMinutes = Number(env.OTP_TTL_MINUTES || 10);
  const trustedDeviceDays = Number(env.TRUSTED_DEVICE_DAYS || 30);
  const watchCompletionPercent = Number(env.WATCH_COMPLETION_PERCENT || 90);
  const meetingCapacity = Number(env.MEETING_CAPACITY || 6);
  const meetingStunUrls = (env.MEETING_STUN_URLS || "").split(",").map(url => url.trim()).filter(Boolean);
  const meetingTurnUrls = (env.MEETING_TURN_URLS || "").split(",").map(url => url.trim()).filter(Boolean);
  const meetingTurnSecret = env.MEETING_TURN_SECRET || "";
  const objectStorage = {
    endpoint: (env.S3_ENDPOINT || "").replace(/\/$/, ""),
    region: env.S3_REGION || "auto",
    bucket: env.S3_BUCKET || "",
    accessKeyId: env.S3_ACCESS_KEY_ID || "",
    secretAccessKey: env.S3_SECRET_ACCESS_KEY || "",
    forcePathStyle: env.S3_FORCE_PATH_STYLE !== "false",
  };
  const storageValues = [objectStorage.endpoint, objectStorage.bucket, objectStorage.accessKeyId, objectStorage.secretAccessKey];
  if (storageValues.some(Boolean) && !storageValues.every(Boolean)) throw new Error("S3 storage requires endpoint, bucket, access key, and secret key");
  if (!Number.isInteger(meetingCapacity) || meetingCapacity < 2 || meetingCapacity > 8) {
    throw new Error("MEETING_CAPACITY must be between 2 and 8");
  }
  if (meetingStunUrls.some(url => !/^stuns?:[^\s]+$/i.test(url)) ||
      meetingTurnUrls.some(url => !/^turns?:[^\s]+$/i.test(url)) ||
      (meetingTurnUrls.length && meetingTurnSecret.length < 32)) {
    throw new Error("Configure valid meeting ICE URLs and a TURN secret of at least 32 characters");
  }
  if (!Number.isSafeInteger(otpTtlMinutes) || otpTtlMinutes < 2 || otpTtlMinutes > 30 || !Number.isSafeInteger(trustedDeviceDays) || trustedDeviceDays < 1 || trustedDeviceDays > 365) {
    throw new Error("OTP_TTL_MINUTES must be 2–30 and TRUSTED_DEVICE_DAYS must be 1–365");
  }
  if (!Number.isFinite(watchCompletionPercent) || watchCompletionPercent < 50 || watchCompletionPercent > 100) {
    throw new Error("WATCH_COMPLETION_PERCENT must be between 50 and 100");
  }
  return {
    port: Number(env.PORT || 5000),
    production,
    sameSite: env.SESSION_SAME_SITE || "lax",
    frontendUrl: frontend.href,
    frontendOrigin: frontend.origin,
    backendOrigin: backend.origin,
    redirectUri: backend.href,
    mongoUri: env.MONGODB_URI,
    dbName: env.MONGODB_DB || "internship_projects",
    sessionSecret: env.SESSION_SECRET,
    otpSecret: env.OTP_SECRET || env.SESSION_SECRET,
    otpTtlMinutes,
    trustedDeviceDays,
    watchCompletionPercent,
    meetingCapacity,
    meetingStunUrls,
    meetingTurnUrls,
    meetingTurnSecret,
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    uploadDir: path.resolve(env.UPLOAD_DIR || "uploads"),
    objectStorage,
    maxVideoBytes: maxVideoMb * 1024 * 1024,
    maxThumbnailBytes: maxThumbnailMb * 1024 * 1024,
    adminEmails: adminEmails.map(email => email.trim().toLowerCase()).filter(Boolean),
    recaptchaSiteKey: env.RECAPTCHA_SITE_KEY || "",
    recaptchaSecretKey: env.RECAPTCHA_SECRET_KEY || "",
    recaptchaHostnames: (env.RECAPTCHA_HOSTNAMES || frontend.hostname).split(",").map(host => host.trim()).filter(Boolean),
    libreTranslateUrl: (env.LIBRETRANSLATE_URL || "http://127.0.0.1:5001").replace(/\/$/, ""),
    ipinfoToken: env.IPINFO_TOKEN || "",
    railwayPublicIngress: production && Boolean(env.RAILWAY_ENVIRONMENT_ID),
    ipHashSecret: env.IP_HASH_SECRET || env.SESSION_SECRET,
    trustedProxies: Number(env.TRUSTED_PROXIES || (production ? 1 : 0)),
    subscriptionPlans: validateSubscriptionConfig(SUBSCRIPTION_PLANS),
    mockCheckoutEnabled: !production && env.MOCK_CHECKOUT_ENABLED !== "false",
    billingEnabled,
    razorpayKeyId: env.RAZORPAY_KEY_ID || "",
    razorpayKeySecret: env.RAZORPAY_KEY_SECRET || "",
    razorpayWebhookSecret: env.RAZORPAY_WEBHOOK_SECRET || "",
    razorpayPlanIds,
    razorpayTotalCount: Math.min(100, Math.max(1, Number(env.RAZORPAY_TOTAL_COUNT || 100))),
    mediaTransferConcurrency: Math.min(64, Math.max(1, Number(env.MEDIA_TRANSFER_CONCURRENCY || 12))),
    mediaTransferQueueLimit: Math.min(5000, Math.max(10, Number(env.MEDIA_TRANSFER_QUEUE_LIMIT || 500))),
    resendApiKey: env.RESEND_API_KEY || "",
    emailFrom: env.EMAIL_FROM || "",
    sellerName: env.SELLER_NAME || "",
    sellerAddress: env.SELLER_ADDRESS || "",
    sellerTaxId: env.SELLER_TAX_ID || "",
    supportEmail: env.SUPPORT_EMAIL || "",
    invoicePrefix: (env.INVOICE_PREFIX || "INV").replace(/[^A-Z0-9-]/gi, "").toUpperCase() || "INV",
    ffmpegPath: env.FFMPEG_PATH || "ffmpeg",
    ffprobePath: env.FFPROBE_PATH || "ffprobe",
  };
}
