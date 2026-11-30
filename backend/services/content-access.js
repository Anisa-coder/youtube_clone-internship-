import { effectiveFeatures } from "./subscriptions.js";

export function contentAccess(video, user, plans, now = new Date()) {
  const features = effectiveFeatures(user, plans, now);
  const paid = Boolean(features.premiumAccess);
  const paidReleaseAt = video.paidReleaseAt ? new Date(video.paidReleaseAt) : null;
  const publicReleaseAt = video.publicReleaseAt ? new Date(video.publicReleaseAt) : null;
  if (paidReleaseAt && now < paidReleaseAt) return { allowed: false, code: "NOT_RELEASED", message: "This video has not been released yet", paid, features };
  if (video.courseOnly && !features.coursesAccess) return { allowed: false, code: "COURSE_REQUIRED", message: "A paid subscription is required for this premium course lesson", paid, features };
  if (publicReleaseAt && now < publicReleaseAt && !features.earlyAccess) return { allowed: false, code: "EARLY_ACCESS_REQUIRED", message: "This video is currently available to paid members", paid, features };
  return { allowed: true, code: "", message: "", paid, features };
}
