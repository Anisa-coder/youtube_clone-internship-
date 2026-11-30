const prices = monthly => Object.freeze({ monthly, quarterly: monthly * 3, yearly: monthly * 12 });
export const BILLING_INTERVALS = Object.freeze({ monthly: 1, quarterly: 3, yearly: 12 });
export const SUBSCRIPTION_PLANS = Object.freeze({
  bronze: Object.freeze({ name: "Bronze", priceInPaise: 9900, prices: prices(9900), monthlyDownloads: 10, maxQuality: 720, watchMinutesPerDay: null, premiumAccess: true, earlyAccess: true, coursesAccess: true, adFree: true,
    features: ["Unlimited watch time", "Full premium and early access", "Exclusive premium courses", "Ad-free viewing", "Up to 720p streaming", "10 offline downloads per month"] }),
  silver: Object.freeze({ name: "Silver", priceInPaise: 19900, prices: prices(19900), monthlyDownloads: 30, maxQuality: 1080, watchMinutesPerDay: null, premiumAccess: true, earlyAccess: true, coursesAccess: true, adFree: true,
    features: ["Unlimited watch time", "Full premium and early access", "Exclusive premium courses", "Ad-free viewing", "Up to 1080p streaming", "30 offline downloads per month"] }),
  gold: Object.freeze({ name: "Gold", priceInPaise: 49900, prices: prices(49900), monthlyDownloads: 100, maxQuality: 2160, watchMinutesPerDay: null, premiumAccess: true, earlyAccess: true, coursesAccess: true, adFree: true,
    features: ["Unlimited watch time", "Full premium and early access", "Exclusive premium courses", "Ad-free viewing", "Up to 4K streaming", "100 offline downloads per month"] }),
});

export const FREE_DAILY_DOWNLOADS = 1;
export const FREE_WATCH_MINUTES = 30;
export const FREE_MAX_QUALITY = 480;
export const FREE_PREMIUM_PREVIEWS = 3;
export const FREE_PREVIEW_SECONDS = 120;
export const FREE_PLAN = Object.freeze({
  tier: null, name: "Free", priceInPaise: 0, monthlyDownloads: null, dailyDownloads: FREE_DAILY_DOWNLOADS,
  maxQuality: FREE_MAX_QUALITY, watchMinutesPerDay: FREE_WATCH_MINUTES, premiumAccess: false,
  earlyAccess: false, coursesAccess: false, adFree: false,
  features: ["30 minutes of viewing per day", "Three premium previews per day", "Up to 480p streaming", "1 public-video download per day"],
});
export const SUBSCRIPTION_CURRENCY = "INR";
export const QUOTA_TIMEZONE = "Asia/Kolkata";

export function validateSubscriptionConfig(plans = SUBSCRIPTION_PLANS) {
  const order = ["bronze", "silver", "gold"];
  let previousQuota = 0;
  for (const tier of order) {
    const plan = plans[tier];
    if (!plan || !Number.isSafeInteger(plan.priceInPaise) || plan.priceInPaise < 1 ||
        !Number.isSafeInteger(plan.monthlyDownloads) || plan.monthlyDownloads <= previousQuota ||
        !Object.values(plan.prices || {}).every(price => Number.isSafeInteger(price) && price > 0) ||
        !Number.isSafeInteger(plan.maxQuality) || !Array.isArray(plan.features)) {
      throw new Error("Subscription plans require positive prices and ascending whole-number quotas");
    }
    previousQuota = plan.monthlyDownloads;
  }
  return plans;
}
