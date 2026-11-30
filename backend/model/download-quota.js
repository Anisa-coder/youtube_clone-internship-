import mongoose from "mongoose";

const downloadQuotaSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  periodKey: { type: String, required: true },
  plan: { type: String, enum: ["free", "bronze", "silver", "gold"], required: true },
  limit: { type: Number, required: true, min: 1 },
  used: { type: Number, default: 0, min: 0 },
  periodEndsAt: { type: Date, required: true },
}, { timestamps: true });

downloadQuotaSchema.index({ user: 1, periodKey: 1 }, { unique: true });

export default mongoose.model("DownloadQuota", downloadQuotaSchema);
