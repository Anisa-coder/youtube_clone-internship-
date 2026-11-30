import mongoose from "mongoose";
const schema = new mongoose.Schema({
  operationId: { type: String, required: true, unique: true },
  kind: { type: String, required: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  comment: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", default: null },
  reason: { type: String, default: "" },
  snapshot: { type: mongoose.Schema.Types.Mixed, default: null },
  metadata: { type: mongoose.Schema.Types.Mixed, default: null },
  createdAt: { type: Date, default: Date.now },
});
schema.index({ createdAt: -1 }); schema.index({ comment: 1, createdAt: -1 });
export default mongoose.model("AdminEvent", schema);
