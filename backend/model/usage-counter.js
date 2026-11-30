import mongoose from "mongoose";

const usageCounterSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  periodKey: { type: String, required: true },
  watchSeconds: { type: Number, default: 0, min: 0 },
  premiumVideos: [{ type: mongoose.Schema.Types.ObjectId, ref: "Video" }],
}, { timestamps: true });
usageCounterSchema.index({ user: 1, periodKey: 1 }, { unique: true });
export default mongoose.model("UsageCounter", usageCounterSchema);
