import mongoose from "mongoose";

const categorySchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  nameKey: { type: String, required: true, lowercase: true, trim: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "Channel", default: null, index: true },
}, { timestamps: true });

categorySchema.index({ owner: 1, nameKey: 1 }, { unique: true });

export default mongoose.model("Category", categorySchema);
