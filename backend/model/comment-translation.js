import mongoose from "mongoose";
const schema = new mongoose.Schema({
  comment: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", required: true },
  version: { type: Number, required: true }, target: { type: String, required: true },
  original: { type: String, required: true },
  machineText: { type: String, default: "" },
  googleText: { type: String, default: "" }, // Legacy translations remain readable.
  provider: { type: String, default: "google" },
  detectedSource: { type: String, default: "" }, correction: { type: String, default: "" },
  correctedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  correctedAt: { type: Date, default: null }, createdAt: { type: Date, default: Date.now },
});
schema.index({ comment: 1, version: 1, target: 1 }, { unique: true });
export default mongoose.model("CommentTranslation", schema);
