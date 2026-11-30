import mongoose from "mongoose";

const courseSchema = new mongoose.Schema({
  channel: { type: mongoose.Schema.Types.ObjectId, ref: "Channel", required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: "", maxlength: 3000 },
  thumbnailFile: { type: String, default: "" },
  thumbnailMime: { type: String, default: "" },
  status: { type: String, enum: ["draft", "published"], default: "draft", index: true },
  lessons: [{ video: { type: mongoose.Schema.Types.ObjectId, ref: "Video", required: true }, title: { type: String, default: "", maxlength: 120 }, _id: false }],
}, { timestamps: true });

courseSchema.index({ channel: 1, createdAt: -1 });
courseSchema.index({ status: 1, updatedAt: -1 });
export default mongoose.model("Course", courseSchema);
