import mongoose from "mongoose";

const watchProgressSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  video: { type: mongoose.Schema.Types.ObjectId, ref: "Video", required: true },
  positionSeconds: { type: Number, default: 0, min: 0 },
  durationSeconds: { type: Number, default: 0, min: 0 },
  watchedPercent: { type: Number, default: 0, min: 0, max: 100 },
  completed: { type: Boolean, default: false },
  completedAt: { type: Date, default: null },
  lastWatchedAt: { type: Date, default: Date.now },
}, { timestamps: true });

watchProgressSchema.index({ user: 1, video: 1 }, { unique: true });
watchProgressSchema.index({ user: 1, lastWatchedAt: -1 });

export default mongoose.model("WatchProgress", watchProgressSchema);
