import mongoose from "mongoose";

const emailOutboxSchema = new mongoose.Schema({
  billingRecord: { type: mongoose.Schema.Types.ObjectId, ref: "BillingRecord", required: true, unique: true },
  to: { type: String, required: true },
  subject: { type: String, required: true },
  html: { type: String, required: true },
  text: { type: String, required: true },
  idempotencyKey: { type: String, required: true, unique: true },
  status: { type: String, enum: ["pending", "sending", "sent", "failed"], default: "pending", index: true },
  attempts: { type: Number, default: 0 },
  nextAttemptAt: { type: Date, default: Date.now, index: true },
  providerId: { type: String, default: "" },
  lastError: { type: String, default: "" },
}, { timestamps: true });
export default mongoose.model("EmailOutbox", emailOutboxSchema);
