import mongoose from "mongoose";

const loginRecordSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  loggedInAt: { type: Date, required: true, default: Date.now, index: true },
  provider: { type: String, enum: ["google"], default: "google" },
  status: { type: String, enum: ["otp_pending", "verified", "trusted_device", "otp_locked", "rate_limited", "email_failed"], required: true, index: true },
  verifiedAt: { type: Date, default: null },
  otpFailedAttempts: { type: Number, default: 0 },
  otpFailures: [{ at: { type: Date, required: true }, ipAddress: { type: String, required: true }, _id: false }],
  trustedDeviceUsed: { type: Boolean, default: false },
  theme: { type: String, enum: ["light", "dark"], required: true },
  themeSource: { type: String, enum: ["login_time", "user_preference"], required: true },
  ipAddress: { type: String, required: true },
  ipHash: { type: String, required: true },
  userAgent: { type: String, default: "", maxlength: 1024 },
  browser: { type: String, default: "Unknown" },
  browserVersion: { type: String, default: "" },
  operatingSystem: { type: String, default: "Unknown" },
  operatingSystemVersion: { type: String, default: "" },
  deviceType: { type: String, enum: ["Desktop", "Mobile", "Tablet"], default: "Desktop" },
  deviceVendor: { type: String, default: "" },
  deviceModel: { type: String, default: "" },
  city: { type: String, default: "" },
  state: { type: String, default: "" },
  country: { type: String, default: "" },
  countryCode: { type: String, default: "" },
  latitude: { type: Number, default: null },
  longitude: { type: Number, default: null },
  timezone: { type: String, default: "" },
}, { timestamps: true });

loginRecordSchema.index({ user: 1, loggedInAt: -1, _id: -1 });

export default mongoose.model("LoginRecord", loginRecordSchema);
