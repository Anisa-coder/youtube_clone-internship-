import mongoose from "mongoose";
const schema = new mongoose.Schema({
  operationId: { type: String, required: true, unique: true },
  kind: { type: String, required: true }, actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  comment: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", default: null },
  payload: { type: mongoose.Schema.Types.Mixed, required: true },
  state: { type: String, enum: ["pending", "applied", "complete", "failed"], default: "pending" },
  createdAt: { type: Date, default: Date.now }, updatedAt: { type: Date, default: Date.now },
});
schema.index({ state: 1, createdAt: 1 });
export default mongoose.model("ModerationOperation", schema);
