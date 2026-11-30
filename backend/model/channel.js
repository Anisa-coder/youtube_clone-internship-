import mongoose from "mongoose";

const channelSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  handle: { type: String, required: true, unique: true, lowercase: true, match: /^[a-z0-9_]{3,30}$/ },
  description: { type: String, default: "", maxlength: 500 },
}, { timestamps: true });

export default mongoose.model("Channel", channelSchema);
