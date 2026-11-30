export function formatTimestamp(value: string, locale?: string, timeZone?: string) {
  return new Date(value).toLocaleString(locale, {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  });
}
