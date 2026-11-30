import { createHash } from "node:crypto";
import { Router } from "express";
import mongoose from "mongoose";
import BillingRecord from "../model/billing-record.js";
import User from "../model/user.js";
import WebhookEvent from "../model/webhook-event.js";
import { createBillingRecord, finalizePaidRecord } from "../services/billing.js";
import { verifyWebhookSignature } from "../services/razorpay.js";
import { planPrice } from "../services/subscriptions.js";

const fromUnix = value => Number.isFinite(Number(value)) && Number(value) > 0 ? new Date(Number(value) * 1000) : null;

async function processEvent(config, event) {
  const subscription = event.payload?.subscription?.entity;
  const payment = event.payload?.payment?.entity;
  const subscriptionId = subscription?.id || payment?.subscription_id || "";
  if (!subscriptionId) return;
  const userId = subscription?.notes?.userId;
  const user = mongoose.isValidObjectId(userId) ? await User.findById(userId) : await User.findOne({
    $or: [{ "subscription.providerSubscriptionId": subscriptionId }, { "subscription.pendingSubscriptionId": subscriptionId }],
  });
  if (!user) return;

  if (event.event === "subscription.charged") {
    let record = await BillingRecord.findOne({ paymentId: payment?.id || "", providerSubscriptionId: subscriptionId });
    if (!record) record = await BillingRecord.findOne({ providerSubscriptionId: subscriptionId, status: { $in: ["created", "authorized"] } }).sort({ createdAt: -1 });
    const tier = record?.tier || subscription?.notes?.tier || user.subscription.pendingTier || user.subscription.tier;
    const billingInterval = record?.billingInterval || subscription?.notes?.billingInterval || user.subscription.pendingBillingInterval || user.subscription.billingInterval || "monthly";
    if (!record && tier) record = await createBillingRecord(config, {
      user: user._id, userName: user.name, userEmail: user.email, kind: "renewal", tier, billingInterval,
      amountInPaise: payment?.amount || planPrice(tier, billingInterval, config.subscriptionPlans) || 0,
      currency: payment?.currency || "INR", status: "authorized", paymentId: payment?.id || "",
      orderId: payment?.order_id || "", providerSubscriptionId: subscriptionId,
    });
    if (record && (payment?.currency !== record.currency || Number(payment?.amount) < record.amountInPaise)) {
      await BillingRecord.updateOne({ _id: record._id }, { $set: { status: "failed", failureReason: "Provider amount or currency did not match the billing record" } });
      return;
    }
    if (record) await finalizePaidRecord(config, record, {
      paymentId: payment?.id || record.paymentId, orderId: payment?.order_id || record.orderId,
      startsAt: fromUnix(subscription?.current_start), expiresAt: fromUnix(subscription?.current_end),
      nextRenewalAt: fromUnix(subscription?.charge_at), autoRenew: true,
    });
  } else if (["subscription.halted", "subscription.pending"].includes(event.event)) {
    await User.updateOne({ _id: user._id, "subscription.providerSubscriptionId": subscriptionId }, { $set: { "subscription.status": "past_due" } });
  } else if (["subscription.cancelled", "subscription.completed"].includes(event.event)) {
    await User.updateOne({ _id: user._id, "subscription.providerSubscriptionId": subscriptionId }, { $set: { "subscription.autoRenew": false, "subscription.cancelAtPeriodEnd": true } });
  }
}

export function createWebhookRouter(config) {
  const router = Router();
  router.post("/razorpay", async (req, res, next) => {
    try {
      if (!verifyWebhookSignature(config, req.body, req.get("x-razorpay-signature") || "")) return res.status(401).json({ error: "Invalid webhook signature" });
      const payload = JSON.parse(req.body.toString("utf8"));
      const eventId = req.get("x-razorpay-event-id") || createHash("sha256").update(req.body).digest("hex");
      let stored;
      try { stored = await WebhookEvent.create({ eventId, event: payload.event, payload }); }
      catch (error) {
        if (error.code !== 11000) throw error;
        stored = await WebhookEvent.findOne({ eventId });
        if (stored?.status === "processed") return res.status(200).json({ received: true, duplicate: true });
      }
      try {
        await processEvent(config, payload);
        await WebhookEvent.updateOne({ _id: stored._id }, { $set: { status: "processed", error: "" } });
      } catch (error) {
        await WebhookEvent.updateOne({ _id: stored._id }, { $set: { status: "failed", error: error.message } });
        throw error;
      }
      res.json({ received: true });
    } catch (error) { next(error); }
  });
  return router;
}
