import mongoose from "mongoose";

const billingRecordSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  invoiceNumber: { type: String, required: true, unique: true },
  kind: { type: String, enum: ["purchase", "renewal", "upgrade", "downgrade", "cancellation", "refund"], required: true },
  fromTier: { type: String, default: null },
  tier: { type: String, enum: ["bronze", "silver", "gold"], required: true },
  billingInterval: { type: String, enum: ["monthly", "quarterly", "yearly"], default: "monthly" },
  amountInPaise: { type: Number, required: true, min: 0 },
  currency: { type: String, default: "INR" },
  status: { type: String, enum: ["created", "authorized", "paid", "failed", "refunded", "canceled"], default: "created", index: true },
  paymentId: { type: String, default: "", index: true },
  orderId: { type: String, default: "", index: true },
  providerSubscriptionId: { type: String, default: "", index: true },
  replacesSubscriptionId: { type: String, default: "" },
  requestId: { type: String, default: "", index: true },
  startsAt: { type: Date, default: null },
  expiresAt: { type: Date, default: null },
  nextRenewalAt: { type: Date, default: null },
  autoRenew: { type: Boolean, default: false },
  failureReason: { type: String, default: "" },
  emailStatus: { type: String, enum: ["pending", "sent", "failed", "not_required"], default: "pending" },
  emailId: { type: String, default: "" },
  emailError: { type: String, default: "" },
  sellerSnapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
  customerSnapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

billingRecordSchema.index({ user: 1, createdAt: -1 });
billingRecordSchema.index({ providerSubscriptionId: 1, paymentId: 1 });
billingRecordSchema.index({ user: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: "string", $gt: "" } } });
export default mongoose.model("BillingRecord", billingRecordSchema);
