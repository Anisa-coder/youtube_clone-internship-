import mongoose from "mongoose";

const schema = new mongoose.Schema({
  comment: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", required: true },
  reporter: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  reason: { type: String, enum: ["inappropriate", "spam", "harassment", "offensive_content"], required: true },
  textSnapshot: { type: String, default: "" },
  versionSnapshot: { type: Number, default: null },
  status: { type: String, enum: ["pending", "dismissed", "hidden"], default: "pending" },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  reviewedAt: { type: Date, default: null },
  lastOperationId: { type: String, default: "" },
}, { timestamps: true });
schema.index({ comment: 1, reporter: 1 }, { unique: true });
schema.index({ status: 1, createdAt: 1 });

export default mongoose.model("CommentReport", schema);
