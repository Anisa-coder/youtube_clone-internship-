import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { addCalendarMonth, proratedUpgradeAmount, quotaPeriod, subscriptionJson, upgradeAmount } from "../services/subscriptions.js";
import { createPlaybackToken, verifyPlaybackToken } from "../services/media.js";
import { verifyCheckoutSignature, verifyWebhookSignature } from "../services/razorpay.js";

test("free quota resets at midnight in India", () => {
  const period = quotaPeriod({}, new Date("2026-09-20T18:29:59.000Z"));
  assert.equal(period.plan, "free");
  assert.equal(period.limit, 1);
  assert.equal(period.periodKey, "free:2026-09-20");
  assert.equal(period.periodEndsAt.toISOString(), "2026-09-20T18:30:00.000Z");
});

test("active paid subscriptions use the calendar month quota", () => {
  const user = { subscription: { tier: "silver", provider: "mock", startsAt: new Date("2026-09-01"), expiresAt: new Date("2026-10-10") } };
  const period = quotaPeriod(user, new Date("2026-09-20T10:00:00.000Z"));
  assert.equal(period.plan, "silver");
  assert.equal(period.limit, 30);
  assert.equal(period.periodKey, "paid:2026-09");
  assert.equal(period.periodEndsAt.toISOString(), "2026-09-30T18:30:00.000Z");
});

test("expired subscriptions automatically receive Free benefits", () => {
  const user = { subscription: { tier: "gold", expiresAt: new Date("2026-09-01") } };
  assert.equal(subscriptionJson(user, new Date("2026-09-20")).status, "free");
  assert.equal(subscriptionJson(user, new Date("2026-09-20")).previousTier, "gold");
  const period = quotaPeriod(user, new Date("2026-09-20"));
  assert.equal(period.plan, "free");
  assert.equal(period.limit, 1);
});

test("one calendar month clamps the last day", () => {
  assert.equal(addCalendarMonth(new Date("2026-01-31T12:00:00.000Z")).toISOString(), "2026-02-28T12:00:00.000Z");
});

test("upgrades charge only the configured price difference", () => {
  assert.equal(upgradeAmount("bronze", "silver"), 10000);
  assert.equal(upgradeAmount("bronze", "gold"), 40000);
  assert.equal(upgradeAmount("gold", "silver"), null);
});

test("prorated upgrades charge for only the remaining paid period", () => {
  const amount = proratedUpgradeAmount("bronze", "silver", new Date("2026-09-01"), new Date("2026-10-01"), new Date("2026-09-16"));
  assert.equal(amount, 5000);
});

test("payment, webhook, and playback signatures reject tampering", () => {
  const config = { razorpayKeySecret: "checkout-secret", razorpayWebhookSecret: "webhook-secret", sessionSecret: "s".repeat(48) };
  const checkout = createHmac("sha256", config.razorpayKeySecret).update("pay_1|sub_1").digest("hex");
  assert.equal(verifyCheckoutSignature(config, { paymentId: "pay_1", subscriptionId: "sub_1", signature: checkout }), true);
  assert.equal(verifyCheckoutSignature(config, { paymentId: "pay_2", subscriptionId: "sub_1", signature: checkout }), false);
  const body = Buffer.from('{"event":"subscription.charged"}');
  const webhook = createHmac("sha256", config.razorpayWebhookSecret).update(body).digest("hex");
  assert.equal(verifyWebhookSignature(config, body, webhook), true);
  const token = createPlaybackToken(config, { videoId: "video-1", maxHeight: 480 });
  assert.equal(verifyPlaybackToken(config, token, "video-1").maxHeight, 480);
  assert.equal(verifyPlaybackToken(config, `${token}x`, "video-1"), null);
});
