import "dotenv/config";
import mongoose from "mongoose";
import User from "../model/user.js";
import { addCalendarMonth } from "../services/subscriptions.js";

const allowedTiers = new Set(["bronze", "silver", "gold"]);
const args = Object.fromEntries(process.argv.slice(2).map(argument => {
  const [key, ...value] = argument.replace(/^--/, "").split("=");
  return [key, value.join("=")];
}));

if (!mongoose.isValidObjectId(args["user-id"]) || !allowedTiers.has(args.tier)) {
  console.error("Usage: npm run subscription:set-tier -- --user-id=<mongo-id> --tier=<bronze|silver|gold> --expected-tier=<bronze|silver|gold>");
  process.exit(1);
}

if (!allowedTiers.has(args["expected-tier"])) {
  console.error("--expected-tier is required to protect against changing a stale subscription state.");
  process.exit(1);
}

await mongoose.connect(process.env.MONGODB_URI, { dbName: process.env.MONGODB_DB || "internship_projects" });
try {
  const user = await User.findOne({ _id: args["user-id"], "subscription.tier": args["expected-tier"] });
  if (!user) throw new Error("User was not found or the current tier no longer matches --expected-tier.");
  if (user.subscription?.provider === "razorpay" || user.subscription?.providerSubscriptionId) {
    throw new Error("Refusing to alter a Razorpay-backed subscription. Use the subscription checkout/cancellation flow instead.");
  }

  const now = new Date();
  const existingExpiry = user.subscription?.expiresAt ? new Date(user.subscription.expiresAt) : null;
  const expiresAt = existingExpiry && existingExpiry > now ? existingExpiry : addCalendarMonth(now);
  const updated = await User.findOneAndUpdate(
    { _id: user._id, "subscription.tier": args["expected-tier"], "subscription.provider": { $ne: "razorpay" } },
    { $set: {
      "subscription.tier": args.tier,
      "subscription.status": "active",
      "subscription.provider": "mock",
      "subscription.startsAt": user.subscription?.startsAt || now,
      "subscription.expiresAt": expiresAt,
      "subscription.nextRenewalAt": null,
      "subscription.autoRenew": false,
      "subscription.cancelAtPeriodEnd": false,
      "subscription.pendingTier": null,
      "subscription.pendingSubscriptionId": "",
    } },
    { returnDocument: "after", runValidators: true },
  );
  if (!updated) throw new Error("Subscription changed while the script was running. Nothing was updated.");
  console.log(JSON.stringify({ userId: String(updated._id), previousTier: args["expected-tier"], tier: updated.subscription.tier, status: updated.subscription.status, expiresAt: updated.subscription.expiresAt }));
} finally {
  await mongoose.disconnect();
}
