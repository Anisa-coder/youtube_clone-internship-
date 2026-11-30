import mongoose from "mongoose";

const trustedDeviceSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  userAgentHash: { type: String, required: true },
  name: { type: String, required: true },
  browser: { type: String, default: "Unknown" },
  browserVersion: { type: String, default: "" },
  operatingSystem: { type: String, default: "Unknown" },
  operatingSystemVersion: { type: String, default: "" },
  deviceType: { type: String, enum: ["Desktop", "Mobile", "Tablet"], default: "Desktop" },
  deviceVendor: { type: String, default: "" },
  deviceModel: { type: String, default: "" },
  createdFromIp: { type: String, required: true },
  lastUsedIp: { type: String, required: true },
  lastUsedAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true, index: true },
  revokedAt: { type: Date, default: null },
}, { timestamps: true });

trustedDeviceSchema.index({ user: 1, revokedAt: 1, expiresAt: -1 });

export default mongoose.model("TrustedDevice", trustedDeviceSchema);
