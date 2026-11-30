import mongoose from "mongoose";

const webhookEventSchema = new mongoose.Schema({
  provider: { type: String, default: "razorpay" },
  eventId: { type: String, required: true, unique: true },
  event: { type: String, required: true, index: true },
  payload: { type: mongoose.Schema.Types.Mixed, required: true },
  status: { type: String, enum: ["pending", "processed", "failed"], default: "pending" },
  error: { type: String, default: "" },
}, { timestamps: true });
export default mongoose.model("WebhookEvent", webhookEventSchema);
