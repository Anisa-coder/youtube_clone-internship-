import mongoose from "mongoose";

const downloadLogSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  video: { type: mongoose.Schema.Types.ObjectId, ref: "Video", required: true, index: true },
  userId: { type: String, required: true },
  videoId: { type: String, required: true },
  download: { type: mongoose.Schema.Types.ObjectId, ref: "Download", default: null },
  timestamp: { type: Date, default: Date.now, index: true },
  completedAt: { type: Date, default: null },
  ipAddress: { type: String, required: true },
  deviceInformation: { type: String, required: true },
  browser: { type: String, required: true },
  userAgent: { type: String, default: "" },
  subscriptionPlan: { type: String, enum: ["free", "bronze", "silver", "gold", "expired"], required: true },
  status: { type: String, enum: ["authorized", "downloading", "completed", "failed", "blocked"], required: true },
  failureReason: { type: String, default: "" },
}, { timestamps: true });

downloadLogSchema.index({ timestamp: -1, _id: -1 });

export default mongoose.model("DownloadLog", downloadLogSchema);
