import mongoose from "mongoose";

const otpChallengeSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  loginRecord: { type: mongoose.Schema.Types.ObjectId, ref: "LoginRecord", required: true, unique: true },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  maxAttempts: { type: Number, default: 3 },
  expiresAt: { type: Date, required: true },
  consumedAt: { type: Date, default: null },
  lockedAt: { type: Date, default: null },
  sentAt: { type: Date, default: null },
  resendCount: { type: Number, default: 0 },
  emailStatus: { type: String, enum: ["pending", "sent", "failed"], default: "pending" },
  emailId: { type: String, default: "" },
  emailError: { type: String, default: "" },
}, { timestamps: true });

otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export default mongoose.model("OtpChallenge", otpChallengeSchema);
