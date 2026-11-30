const KEY = "video-free-usage";
const WATCH_LIMIT = 30 * 60;
const PREVIEW_LIMIT = 3;

type GuestUsage = { day: string; watchSeconds: number; premiumVideos: string[]; downloadedVideos: string[] };

function dayKey() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function getGuestUsage(): GuestUsage {
  const empty = { day: dayKey(), watchSeconds: 0, premiumVideos: [], downloadedVideos: [] };
  if (typeof window === "undefined") return empty;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null") as GuestUsage | null;
    return saved?.day === empty.day ? saved : empty;
  } catch { return empty; }
}

function save(value: GuestUsage) {
  localStorage.setItem(KEY, JSON.stringify(value));
  window.dispatchEvent(new Event("guest-usage-change"));
  return value;
}

export function addGuestWatch(seconds: number) {
  const usage = getGuestUsage();
  usage.watchSeconds = Math.min(WATCH_LIMIT, usage.watchSeconds + Math.max(0, Math.floor(seconds)));
  return save(usage);
}

export function reserveGuestPreview(videoId: string) {
  const usage = getGuestUsage();
  if (usage.premiumVideos.includes(videoId)) return usage;
  if (usage.premiumVideos.length >= PREVIEW_LIMIT) return null;
  usage.premiumVideos.push(videoId);
  return save(usage);
}

export function canGuestDownload(videoId: string) {
  const usage = getGuestUsage();
  return usage.downloadedVideos.length < 1 && !usage.downloadedVideos.includes(videoId);
}

export function recordGuestDownload(videoId: string) {
  const usage = getGuestUsage();
  if (!usage.downloadedVideos.includes(videoId)) usage.downloadedVideos.push(videoId);
  return save(usage);
}

export function guestUsageForImport(userId: string) {
  const usage = getGuestUsage();
  const marker = `${KEY}-imported:${userId}:${usage.day}`;
  if (localStorage.getItem(marker)) return null;
  return { marker, watchSeconds: usage.watchSeconds, premiumVideoIds: usage.premiumVideos };
}

export function markGuestUsageImported(marker: string) { localStorage.setItem(marker, "1"); }

export const guestLimits = { watchSeconds: WATCH_LIMIT, premiumPreviews: PREVIEW_LIMIT };
