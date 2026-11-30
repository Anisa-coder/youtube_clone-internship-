import mongoose from "mongoose";

const playbackSegmentSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  sessionId: { type: String, required: true },
  segmentKey: { type: String, required: true },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
playbackSegmentSchema.index({ sessionId: 1, segmentKey: 1 }, { unique: true });
playbackSegmentSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export default mongoose.model("PlaybackSegment", playbackSegmentSchema);
