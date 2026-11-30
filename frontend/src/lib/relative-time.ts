const minute = 60_000;
const day = 24 * 60 * minute;
const units = [
  ["year", 365 * day],
  ["month", 365 * day / 12],
  ["week", 7 * day],
  ["day", day],
  ["hour", 60 * minute],
  ["minute", minute],
] as const;
const formatter = new Intl.RelativeTimeFormat("en", { numeric: "always" });

export function formatRelativeTime(timestamp: number, now: number) {
  const difference = timestamp - now;
  if (!Number.isFinite(difference)) return "";
  const elapsed = Math.abs(difference);
  const unit = units.find(([, size]) => elapsed >= size);
  if (!unit) return "Just now";
  const [name, size] = unit;
  return formatter.format(Math.sign(difference) * Math.floor(elapsed / size), name);
}
