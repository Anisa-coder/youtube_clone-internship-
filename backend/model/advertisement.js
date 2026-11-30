import mongoose from "mongoose";

const advertisementSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 100 },
  videoFile: { type: String, required: true },
  mimeType: { type: String, required: true },
  durationSeconds: { type: Number, required: true, min: 1, max: 30 },
  active: { type: Boolean, default: false, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

advertisementSchema.index({ active: 1, createdAt: -1 });
export default mongoose.model("Advertisement", advertisementSchema);
