import mongoose from "mongoose";

const videoSchema = new mongoose.Schema({
  channel: { type: mongoose.Schema.Types.ObjectId, ref: "Channel", required: true, index: true },
  category: { type: mongoose.Schema.Types.ObjectId, ref: "Category", default: null, index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, default: "", maxlength: 5000 },
  videoFile: { type: String, required: true },
  subtitleLanguage: { type: String, default: null },
  subtitleFile: { type: String, default: null },
  thumbnailFile: { type: String, required: true },
  videoMime: { type: String, required: true },
  videoSize: { type: Number, default: 0, min: 0 },
  thumbnailMime: { type: String, required: true },
  accessLevel: { type: String, enum: ["public", "premium"], default: "public", index: true },
  paidReleaseAt: { type: Date, default: null, index: true },
  publicReleaseAt: { type: Date, default: null, index: true },
  courseOnly: { type: Boolean, default: false, index: true },
  processingStatus: { type: String, enum: ["pending", "processing", "ready", "failed"], default: "pending", index: true },
  processingError: { type: String, default: "" },
  durationSeconds: { type: Number, default: 0, min: 0 },
  previewIntervalSeconds: { type: Number, default: 10, min: 1 },
  previewCount: { type: Number, default: 0, min: 0 },
  renditions: [{ quality: Number, playlistFile: String, downloadFile: String, fileSize: Number }],
}, { timestamps: true });
videoSchema.index({ createdAt: -1, _id: -1 });

export default mongoose.model("Video", videoSchema);
