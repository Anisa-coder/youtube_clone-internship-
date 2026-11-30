import mongoose from "mongoose";

const downloadLockSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
  download: { type: mongoose.Schema.Types.ObjectId, ref: "Download", default: null },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

downloadLockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model("DownloadLock", downloadLockSchema);
