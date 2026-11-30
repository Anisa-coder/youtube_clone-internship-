import mongoose from "mongoose";

const downloadSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  video: { type: mongoose.Schema.Types.ObjectId, ref: "Video", required: true },
  periodKey: { type: String, required: true },
  plan: { type: String, enum: ["free", "bronze", "silver", "gold"], required: true },
  status: { type: String, enum: ["reserving", "pending", "downloading", "completed", "failed"], default: "pending" },
  quotaReserved: { type: Boolean, default: false },
  fileSize: { type: Number, default: 0, min: 0 },
  downloadedAt: { type: Date, default: null },
  authorizationExpiresAt: { type: Date, default: null },
  failureReason: { type: String, default: "" },
  currentLog: { type: mongoose.Schema.Types.ObjectId, ref: "DownloadLog", default: null },
}, { timestamps: true });

downloadSchema.index({ user: 1, video: 1, periodKey: 1 }, { unique: true });
downloadSchema.index({ user: 1, createdAt: -1, _id: -1 });

export default mongoose.model("Download", downloadSchema);
