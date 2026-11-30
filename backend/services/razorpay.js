import { createHmac, timingSafeEqual } from "node:crypto";

function signature(secret, value) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export function verifyCheckoutSignature(config, { paymentId, subscriptionId, signature: supplied }) {
  if (![paymentId, subscriptionId, supplied].every(value => typeof value === "string" && value)) return false;
  const expected = signature(config.razorpayKeySecret, `${paymentId}|${subscriptionId}`);
  const left = Buffer.from(expected, "hex");
  const right = Buffer.from(supplied, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

export function verifyWebhookSignature(config, body, supplied) {
  if (!Buffer.isBuffer(body) || typeof supplied !== "string") return false;
  const expected = signature(config.razorpayWebhookSecret, body);
  const left = Buffer.from(expected, "hex");
  const right = Buffer.from(supplied, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function razorpayRequest(config, method, pathname, body) {
  if (!config.billingEnabled) throw Object.assign(new Error("Razorpay billing is not configured"), { status: 503 });
  const response = await fetch(`https://api.razorpay.com/v1${pathname}`, {
    method,
    headers: { Authorization: `Basic ${Buffer.from(`${config.razorpayKeyId}:${config.razorpayKeySecret}`).toString("base64")}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(payload.error?.description || "Razorpay request failed"), { status: response.status, providerPayload: payload });
  return payload;
}

export function createSubscription(config, { tier, billingInterval = "monthly", user, startAt, addonAmount = 0 }) {
  const body = {
    plan_id: config.razorpayPlanIds[tier]?.[billingInterval], quantity: 1, total_count: config.razorpayTotalCount, customer_notify: true,
    notes: { userId: String(user._id), tier, billingInterval },
  };
  if (startAt) body.start_at = Math.floor(new Date(startAt).getTime() / 1000);
  if (addonAmount > 0) body.addons = [{ item: { name: `Prorated ${tier} upgrade`, amount: addonAmount, currency: "INR" } }];
  return razorpayRequest(config, "POST", "/subscriptions", body);
}

export function cancelSubscription(config, subscriptionId, atCycleEnd = true) {
  return razorpayRequest(config, "POST", `/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, { cancel_at_cycle_end: atCycleEnd ? 1 : 0 });
}

export function fetchPayment(config, paymentId) {
  return razorpayRequest(config, "GET", `/payments/${encodeURIComponent(paymentId)}`);
}

export function fetchSubscription(config, subscriptionId) {
  return razorpayRequest(config, "GET", `/subscriptions/${encodeURIComponent(subscriptionId)}`);
}
