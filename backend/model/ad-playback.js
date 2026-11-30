import mongoose from "mongoose";

const adPlaybackSchema = new mongoose.Schema({
  sessionId: { type: String, required: true, unique: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  advertisement: { type: mongoose.Schema.Types.ObjectId, ref: "Advertisement", required: true },
  completedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

adPlaybackSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export default mongoose.model("AdPlayback", adPlaybackSchema);
