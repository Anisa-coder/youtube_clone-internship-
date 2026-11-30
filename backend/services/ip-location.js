import { publicIp } from "./protection.js";

export function geolocationIp(req, config) {
  // Only the public Railway edge replaces these headers. Use them for location display only.
  const address = config.railwayPublicIngress ? req.get("x-real-ip") : req.ip;
  const ip = typeof address === "string" ? address.trim().replace(/^::ffff:/i, "") : "";
  return publicIp(ip) ? ip : "";
}

export async function lookupCountry(ip, token) {
  if (!token || !publicIp(ip)) return null;
  try {
    const response = await fetch(`https://api.ipinfo.io/lite/${encodeURIComponent(ip)}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (typeof data.country_code !== "string" || !/^[A-Z]{2}$/.test(data.country_code)) return null;
    return {
      code: data.country_code,
      name: typeof data.country === "string" ? data.country : "",
    };
  } catch {
    return null;
  }
}
