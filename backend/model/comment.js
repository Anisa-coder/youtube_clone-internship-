import mongoose from "mongoose";

const commentSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  video: { type: mongoose.Schema.Types.ObjectId, ref: "Video", required: true, index: true },
  text: { type: String, default: "", trim: true, maxlength: 2000 },
  normalizedText: { type: String, default: "", index: true },
  parentComment: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", default: null },
  mentions: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  mentionHandles: [{ type: String }],
  editedAt: { type: Date, default: null },
  deletedAt: { type: Date, default: null },
  version: { type: Number, default: 0 },
  lastOperationId: { type: String, default: "" },
  history: [{ operationId: String, action: { type: String, enum: ["edit", "delete"] }, text: String, mentions: [mongoose.Schema.Types.ObjectId], mentionHandles: [String], changedAt: Date, version: Number }],
  moderationStatus: { type: String, enum: ["visible", "hidden"], default: "visible" },
  moderationHistory: [{ operationId: String, action: { type: String, enum: ["hide", "restore"] }, administrator: mongoose.Schema.Types.ObjectId, report: mongoose.Schema.Types.ObjectId, at: Date }],
}, { timestamps: true });
commentSchema.index({ video: 1, createdAt: -1, _id: -1 });
commentSchema.index({ parentComment: 1, createdAt: 1, _id: 1 });

export default mongoose.model("Comment", commentSchema);
