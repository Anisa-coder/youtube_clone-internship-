import { createHmac, randomInt } from "node:crypto";
import { UAParser } from "ua-parser-js";
import { publicIp } from "./protection.js";
import { geolocationIp, lookupCountry } from "./ip-location.js";

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function loginTheme(date = new Date()) {
  const hour = new Date(date.getTime() + IST_OFFSET_MS).getUTCHours();
  return hour >= 5 && hour < 12 ? "light" : "dark";
}

export function requestIp(req) {
  return String(req.ip || req.socket?.remoteAddress || "unknown").replace(/^::ffff:/, "");
}

export function loginClient(userAgent = "") {
  const value = String(userAgent).slice(0, 1024);
  const parser = new UAParser(value);
  const browser = parser.getBrowser();
  const os = parser.getOS();
  const device = parser.getDevice();
  const deviceType = device.type === "mobile" ? "Mobile" : device.type === "tablet" ? "Tablet" : "Desktop";
  return {
    userAgent: value, browser: browser.name || "Unknown", browserVersion: browser.version || "",
    operatingSystem: os.name || "Unknown", operatingSystemVersion: os.version || "", deviceType,
    deviceVendor: device.vendor || "", deviceModel: device.model || "",
  };
}

export function deviceName(client) {
  return [client.deviceVendor, client.deviceModel].filter(Boolean).join(" ") || `${client.operatingSystem} ${client.deviceType}`;
}

export function securityHash(value, secret) {
  return createHmac("sha256", secret).update(String(value || "unknown")).digest("hex");
}

export function generateOtp() {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function otpHash(challengeId, code, secret) {
  return securityHash(`${challengeId}:${code}`, secret);
}

export async function loginLocation(ipAddress, config) {
  const empty = { city: "", state: "", country: "", countryCode: "", latitude: null, longitude: null, timezone: "" };
  if (!config.ipinfoToken || !publicIp(ipAddress)) return empty;
  try {
    const response = await fetch(`https://ipinfo.io/${encodeURIComponent(ipAddress)}/json?token=${encodeURIComponent(config.ipinfoToken)}`, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return empty;
    const result = await response.json();
    const coordinates = String(result.loc || "").split(",");
    const latitude = coordinates.length === 2 ? Number(coordinates[0]) : Number.NaN;
    const longitude = coordinates.length === 2 ? Number(coordinates[1]) : Number.NaN;
    const countryCode = /^[A-Z]{2}$/.test(result.country_code || "") ? result.country_code : /^[A-Z]{2}$/.test(result.country || "") ? result.country : "";
    const country = typeof result.country_name === "string" ? result.country_name : countryCode ? new Intl.DisplayNames(["en"], { type: "region" }).of(countryCode) || countryCode : "";
    return {
      city: typeof result.city === "string" ? result.city : "",
      state: typeof result.region === "string" ? result.region : "",
      country, countryCode,
      latitude: Number.isFinite(latitude) ? latitude : null,
      longitude: Number.isFinite(longitude) ? longitude : null,
      timezone: typeof result.timezone === "string" ? result.timezone : "",
    };
  } catch { return empty; }
}

export async function loginContext(req, config) {
  const ipAddress = requestIp(req);
  const client = loginClient(req.get("user-agent"));
  const locationIp = config.railwayPublicIngress ? geolocationIp(req, config) : ipAddress;
  const location = await loginLocation(locationIp, config);
  if (!location.countryCode) {
    const country = await lookupCountry(locationIp, config.ipinfoToken);
    if (country) {
      location.country = country.name || country.code;
      location.countryCode = country.code;
    }
  }
  return {
    ipAddress, ipHash: securityHash(ipAddress, config.ipHashSecret || config.sessionSecret),
    userAgentHash: securityHash(client.userAgent, config.sessionSecret), ...client, ...location,
  };
}

export function publicLoginRecord(record) {
  return {
    id: String(record._id), loggedInAt: record.loggedInAt, verifiedAt: record.verifiedAt,
    provider: record.provider, status: record.status, otpFailedAttempts: record.otpFailedAttempts || 0, otpFailures: record.otpFailures || [],
    trustedDeviceUsed: Boolean(record.trustedDeviceUsed), theme: record.theme, themeSource: record.themeSource,
    ipAddress: record.ipAddress, browser: record.browser, browserVersion: record.browserVersion || "",
    operatingSystem: record.operatingSystem, operatingSystemVersion: record.operatingSystemVersion || "",
    deviceType: record.deviceType, deviceVendor: record.deviceVendor || "", deviceModel: record.deviceModel || "",
    city: record.city || "", state: record.state || "", country: record.country || "", countryCode: record.countryCode || "",
    latitude: record.latitude ?? null, longitude: record.longitude ?? null, timezone: record.timezone || "",
  };
}

export function publicTrustedDevice(device) {
  return {
    id: String(device._id), name: device.name, browser: device.browser, browserVersion: device.browserVersion || "",
    operatingSystem: device.operatingSystem, operatingSystemVersion: device.operatingSystemVersion || "",
    deviceType: device.deviceType, deviceVendor: device.deviceVendor || "", deviceModel: device.deviceModel || "",
    createdAt: device.createdAt, lastUsedAt: device.lastUsedAt, lastUsedIp: device.lastUsedIp,
    expiresAt: device.expiresAt, revokedAt: device.revokedAt,
  };
}

export function publicAuthSession(session, currentId) {
  const active = !session.revokedAt && new Date(session.expiresAt) > new Date();
  return {
    id: String(session._id), current: String(session._id) === String(currentId), active,
    createdAt: session.createdAt, lastSeenAt: session.lastSeenAt, expiresAt: session.expiresAt,
    revokedAt: session.revokedAt, revokedReason: session.revokedReason || "", ipAddress: session.ipAddress,
    browser: session.browser, browserVersion: session.browserVersion || "", operatingSystem: session.operatingSystem,
    deviceType: session.deviceType, deviceModel: session.deviceModel || "", city: session.city || "", state: session.state || "", country: session.country || "",
  };
}
