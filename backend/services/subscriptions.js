import { BILLING_INTERVALS, FREE_DAILY_DOWNLOADS, FREE_PLAN, QUOTA_TIMEZONE, SUBSCRIPTION_CURRENCY, SUBSCRIPTION_PLANS } from "../config/subscriptions.js";
import User from "../model/user.js";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function activeSubscription(user, now = new Date()) {
  const subscription = user?.subscription;
  if (!subscription?.tier || !subscription.expiresAt || new Date(subscription.expiresAt) <= now) return null;
  return subscription;
}

export function subscriptionJson(user, now = new Date()) {
  const subscription = activeSubscription(user, now);
  return subscription ? {
    tier: subscription.tier,
    status: "active",
    provider: subscription.provider || "mock",
    startsAt: subscription.startsAt,
    expiresAt: subscription.expiresAt,
    nextRenewalAt: subscription.nextRenewalAt || subscription.expiresAt,
    autoRenew: subscription.autoRenew !== false,
    cancelAtPeriodEnd: Boolean(subscription.cancelAtPeriodEnd),
    pendingTier: subscription.pendingTier || null,
    billingInterval: subscription.billingInterval || "monthly",
    pendingBillingInterval: subscription.pendingBillingInterval || null,
  } : {
    tier: null, status: "free", provider: null, startsAt: null, expiresAt: null, nextRenewalAt: null,
    autoRenew: false, cancelAtPeriodEnd: false, pendingTier: null, billingInterval: "monthly", pendingBillingInterval: null,
    previousTier: user?.subscription?.tier || null,
    previousExpiredAt: user?.subscription?.expiresAt || null,
  };
}

export function plansJson(plans = SUBSCRIPTION_PLANS) {
  return [{ ...FREE_PLAN, currency: SUBSCRIPTION_CURRENCY }, ...Object.entries(plans).map(([tier, plan]) => ({ tier, ...plan, currency: SUBSCRIPTION_CURRENCY }))];
}

export function planPrice(tier, interval = "monthly", plans = SUBSCRIPTION_PLANS) {
  return plans[tier]?.prices?.[interval] ?? null;
}

export function upgradeAmount(fromTier, toTier, interval = "monthly", plans = SUBSCRIPTION_PLANS) {
  const order = ["bronze", "silver", "gold"];
  if (order.indexOf(toTier) <= order.indexOf(fromTier)) return null;
  return planPrice(toTier, interval, plans) - planPrice(fromTier, interval, plans);
}

function zonedParts(now) {
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth(), day: shifted.getUTCDate() };
}

function istMidnightUtc(year, month, day) {
  return new Date(Date.UTC(year, month, day) - IST_OFFSET_MS);
}

export function quotaPeriod(user, now = new Date(), plans = SUBSCRIPTION_PLANS) {
  const { year, month, day } = zonedParts(now);
  const subscription = activeSubscription(user, now);
  if (!subscription) {
    return {
      plan: "free", limit: FREE_DAILY_DOWNLOADS,
      periodKey: `free:${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
      periodEndsAt: istMidnightUtc(year, month, day + 1), timezone: QUOTA_TIMEZONE,
    };
  }
  return {
    plan: subscription.tier, limit: plans[subscription.tier].monthlyDownloads,
    periodKey: `paid:${year}-${String(month + 1).padStart(2, "0")}`,
    periodEndsAt: istMidnightUtc(year, month + 1, 1), timezone: QUOTA_TIMEZONE,
  };
}

export function addCalendarMonths(now = new Date(), count = 1) {
  const result = new Date(now);
  const originalDay = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + count);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(originalDay, lastDay));
  return result;
}

export function addBillingInterval(now = new Date(), interval = "monthly") {
  return addCalendarMonths(now, BILLING_INTERVALS[interval] || 1);
}

export const addCalendarMonth = now => addCalendarMonths(now, 1);

export function proratedUpgradeAmount(fromTier, toTier, startsAt, expiresAt, now = new Date(), plans = SUBSCRIPTION_PLANS, interval = "monthly") {
  const difference = upgradeAmount(fromTier, toTier, interval, plans);
  if (difference === null) return null;
  const period = Math.max(1, new Date(expiresAt).getTime() - new Date(startsAt).getTime());
  const remaining = Math.max(0, new Date(expiresAt).getTime() - now.getTime());
  return Math.max(50, Math.round(difference * Math.min(1, remaining / period)));
}

export function effectiveFeatures(user, plans = SUBSCRIPTION_PLANS, now = new Date()) {
  const active = activeSubscription(user, now);
  return active ? { tier: active.tier, ...plans[active.tier] } : FREE_PLAN;
}

export async function reconcileExpiredSubscriptions(now = new Date()) {
  const users = await User.find({ "subscription.tier": { $ne: null }, "subscription.expiresAt": { $lte: now }, "subscription.status": { $in: ["active", "past_due"] } }).limit(1000);
  let modifiedCount = 0;
  for (const user of users) {
    const subscription = user.subscription;
    if (subscription.pendingTier) {
      const startsAt = new Date(subscription.expiresAt);
      const billingInterval = subscription.pendingBillingInterval || subscription.billingInterval || "monthly";
      subscription.tier = subscription.pendingTier;
      subscription.billingInterval = billingInterval;
      subscription.status = "active";
      subscription.startsAt = startsAt;
      subscription.expiresAt = addBillingInterval(startsAt, billingInterval);
      subscription.nextRenewalAt = subscription.autoRenew ? subscription.expiresAt : null;
      subscription.providerSubscriptionId = subscription.pendingSubscriptionId || subscription.providerSubscriptionId;
      subscription.pendingTier = null;
      subscription.pendingBillingInterval = null;
      subscription.pendingSubscriptionId = "";
    } else subscription.status = "none";
    await user.save();
    modifiedCount++;
  }
  return { matchedCount: users.length, modifiedCount };
}
