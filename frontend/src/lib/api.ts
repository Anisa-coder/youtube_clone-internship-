export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000").replace(/\/$/, "");

export type Tier = "bronze" | "silver" | "gold";
export type BillingInterval = "monthly" | "quarterly" | "yearly";
export type Subscription = { tier: Tier | null; status: "active" | "free"; provider: "mock" | "razorpay" | null; startsAt: string | null; expiresAt: string | null; nextRenewalAt: string | null; autoRenew: boolean; cancelAtPeriodEnd: boolean; pendingTier: Tier | null; billingInterval: BillingInterval; pendingBillingInterval: BillingInterval | null; previousTier?: Tier | null; previousExpiredAt?: string | null };
export type Theme = "light" | "dark";
export type User = { id: string; email: string; name: string; picture: string; username: string; isAdmin: boolean; country?: string; displayCountry: boolean; language?: string; preferredLanguage?: string; theme: Theme; themeCustomized: boolean; themeUpdatedAt: string | null; subscription: Subscription };
export type LoginRecord = {
  id: string; loggedInAt: string; verifiedAt: string | null; provider: "google";
  status: "otp_pending" | "verified" | "trusted_device" | "otp_locked" | "rate_limited" | "email_failed";
  otpFailedAttempts: number; otpFailures: { at: string; ipAddress: string }[]; trustedDeviceUsed: boolean; theme: Theme; themeSource: "login_time" | "user_preference";
  ipAddress: string; browser: string; browserVersion: string; operatingSystem: string; operatingSystemVersion: string;
  deviceType: "Desktop" | "Mobile" | "Tablet"; deviceVendor: string; deviceModel: string;
  city: string; state: string; country: string; countryCode: string; latitude: number | null; longitude: number | null; timezone: string;
};
export type TrustedDevice = { id: string; name: string; browser: string; browserVersion: string; operatingSystem: string; operatingSystemVersion: string; deviceType: "Desktop" | "Mobile" | "Tablet"; deviceVendor: string; deviceModel: string; createdAt: string; lastUsedAt: string; lastUsedIp: string; expiresAt: string; revokedAt: string | null };
export type AuthSession = { id: string; current: boolean; active: boolean; createdAt: string; lastSeenAt: string; expiresAt: string; revokedAt: string | null; revokedReason: string; ipAddress: string; browser: string; browserVersion: string; operatingSystem: string; deviceType: "Desktop" | "Mobile" | "Tablet"; deviceModel: string; city: string; state: string; country: string };
export type SecurityOverview = { loginHistory: LoginRecord[]; trustedDevices: TrustedDevice[]; sessions: AuthSession[]; trustedDeviceDays: number };
export type Channel = { id: string; name: string; handle: string; description: string; createdAt: string; picture?: string };
export type VideoCategory = { id: string; name: string; custom: boolean; owner: { id: string; handle: string } | null };
export type Video = { id: string; channel: Channel; category: VideoCategory | null; name: string; description: string; createdAt: string; thumbnailUrl: string; subtitleLanguage?: string | null; accessLevel: "public" | "premium"; paidReleaseAt: string | null; publicReleaseAt: string | null; courseOnly: boolean; processingStatus: "pending" | "processing" | "ready" | "failed"; durationSeconds: number; availableQualities: number[]; previewIntervalSeconds: number; previewCount: number };
export type VideoDetails = Video & { likes: number; dislikes: number; commentCount: number; myReaction: "like" | "dislike" | null; saved: boolean };
export type VideoSubtitle = { url: string; language: string };
export type Comment = {
  id: string; videoId: string; parentCommentId: string | null; text: string;
  createdAt: string; editedAt: string | null; editExpiresAt: string; deleted: boolean; hidden: boolean; version: number;
  likes: number; dislikes: number; replyCount: number; myReaction: "like" | "dislike" | null;
  mentions: string[];
  author: { id: string; username: string; name: string; picture: string; country: string };
};
export type PublicUser = { id: string; username: string; name: string; picture: string };
export type Page<T> = { items: T[]; page: number; limit: number; total: number };
export type DownloadQuota = { plan: "free" | Tier; limit: number; used: number; remaining: number; resetsAt: string; timezone: string };
export type DownloadEntry = { id: string; status: "reserving" | "pending" | "downloading" | "completed" | "failed"; plan: "free" | Tier; fileSize: number; downloadDate: string; failureReason: string; video: { id: string; name: string; thumbnailUrl: string } | null };
export type PlanFeatures = { maxQuality: number; watchMinutesPerDay: number | null; premiumAccess: boolean; features: string[] };
export type SubscriptionPlan = PlanFeatures & { tier: Tier | null; name: string; priceInPaise: number; prices?: Record<BillingInterval, number>; availableIntervals?: BillingInterval[]; monthlyDownloads: number | null; dailyDownloads?: number; currency: "INR" };
export type Usage = { watchSeconds: number; watchLimitSeconds: number | null; remainingWatchSeconds: number | null; premiumPreviewsUsed: number; premiumPreviewsLimit: number | null };
export type BillingRecord = { id: string; invoiceNumber: string; kind: string; fromTier: Tier | null; tier: Tier; billingInterval: BillingInterval; amountInPaise: number; currency: string; status: string; paymentId: string | null; orderId: string | null; subscriptionId: string | null; startsAt: string | null; expiresAt: string | null; nextRenewalAt: string | null; autoRenew: boolean; failureReason: string; emailStatus: string; emailError: string; createdAt: string };
export type Course = { id: string; title: string; description: string; status: "draft" | "published"; thumbnailUrl: string | null; channel: Channel; lessons: Array<{ video: Video; title: string; completed?: boolean }>; progress?: { completed: number; total: number } };
export type AdvertisementPlayback = { id: string; title: string; durationSeconds: number; skipAfterSeconds: number; sessionId: string; url: string };
export type Advertisement = { id: string; title: string; durationSeconds: number; active: boolean; createdAt: string };

export class ApiError extends Error {
  constructor(public status: number, message: string, public code = "", public retryAfterSeconds = 0, public captchaRequired = false) { super(message); }
}

export function mediaUrl(path: string) { return new URL(path, API_BASE).toString(); }
export function avatarUrl(path: string) { return path.startsWith("/") ? mediaUrl(path) : path; }

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      ...(options.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new ApiError(response.status, payload.error || `Request failed (${response.status})`, payload.code, payload.retryAfterSeconds, payload.captchaRequired);
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export function signIn() {
  // OAuth must navigate to the backend so Google can redirect the browser back with its session cookie.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`${API_BASE}/auth/google`);
}
