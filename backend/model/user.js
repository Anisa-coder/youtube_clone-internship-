import mongoose from "mongoose";

const userSchema = new mongoose.Schema({
  googleId: { type: String, required: true, unique: true },
  email: { type: String, required: true },
  name: { type: String, default: "" },
  picture: { type: String, default: "" },
  googlePicture: { type: String, default: "" },
  country: { type: String, default: "" },
  displayCountry: { type: Boolean, default: true },
  inferredLanguage: { type: String, default: "" },
  preferredLanguage: { type: String, default: "" },
  theme: { type: String, enum: ["light", "dark"], default: null },
  themeCustomized: { type: Boolean, default: false },
  themeUpdatedAt: { type: Date, default: null },
  locationIpHash: { type: String, default: "" },
  locationDetectedAt: { type: Date, default: null },
  username: { type: String, unique: true, sparse: true, lowercase: true, match: /^[a-z0-9_]{3,30}$/ },
  subscription: {
    tier: { type: String, enum: ["bronze", "silver", "gold"], default: null },
    status: { type: String, enum: ["active", "past_due", "canceled", "none"], default: "none" },
    provider: { type: String, enum: ["mock", "razorpay"], default: null },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    nextRenewalAt: { type: Date, default: null },
    autoRenew: { type: Boolean, default: false },
    cancelAtPeriodEnd: { type: Boolean, default: false },
    pendingTier: { type: String, enum: ["bronze", "silver", "gold", null], default: null },
    billingInterval: { type: String, enum: ["monthly", "quarterly", "yearly"], default: "monthly" },
    pendingBillingInterval: { type: String, enum: ["monthly", "quarterly", "yearly", null], default: null },
    providerSubscriptionId: { type: String, default: "" },
    pendingSubscriptionId: { type: String, default: "" },
    checkoutRequestId: { type: String, default: null },
  },
});

const User = mongoose.model("User", userSchema);

export default User;
