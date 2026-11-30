import mongoose from "mongoose";

const authSessionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  loginRecord: { type: mongoose.Schema.Types.ObjectId, ref: "LoginRecord", required: true },
  trustedDevice: { type: mongoose.Schema.Types.ObjectId, ref: "TrustedDevice", default: null },
  sessionHash: { type: String, required: true, unique: true },
  createdAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true, index: true },
  revokedAt: { type: Date, default: null },
  revokedReason: { type: String, default: "" },
  ipAddress: { type: String, required: true },
  browser: { type: String, default: "Unknown" },
  browserVersion: { type: String, default: "" },
  operatingSystem: { type: String, default: "Unknown" },
  deviceType: { type: String, enum: ["Desktop", "Mobile", "Tablet"], default: "Desktop" },
  deviceModel: { type: String, default: "" },
  city: { type: String, default: "" },
  state: { type: String, default: "" },
  country: { type: String, default: "" },
}, { timestamps: false });

authSessionSchema.index({ user: 1, createdAt: -1 });

export default mongoose.model("AuthSession", authSessionSchema);
