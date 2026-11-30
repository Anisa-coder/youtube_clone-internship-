import mongoose from "mongoose";
const schema = new mongoose.Schema({
  translation: { type: mongoose.Schema.Types.ObjectId, ref: "CommentTranslation", required: true },
  comment: { type: mongoose.Schema.Types.ObjectId, ref: "Comment", required: true },
  reporter: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  commentVersion: { type: Number, required: true }, target: { type: String, required: true },
  feedback: { type: String, default: "", maxlength: 1000 },
  status: { type: String, enum: ["pending", "dismissed", "corrected"], default: "pending" },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  reviewedAt: { type: Date, default: null },
  lastOperationId: { type: String, default: "" },
}, { timestamps: true });
schema.index({ translation: 1, reporter: 1 }, { unique: true });
schema.index({ status: 1, createdAt: 1 });
export default mongoose.model("TranslationReport", schema);
