import mongoose from "mongoose";

const mediaJobSchema = new mongoose.Schema({
  video: { type: mongoose.Schema.Types.ObjectId, ref: "Video", required: true, unique: true },
  status: { type: String, enum: ["pending", "processing", "complete", "failed"], default: "pending", index: true },
  attempts: { type: Number, default: 0 },
  error: { type: String, default: "" },
  lockedAt: { type: Date, default: null },
}, { timestamps: true });
export default mongoose.model("MediaJob", mediaJobSchema);
