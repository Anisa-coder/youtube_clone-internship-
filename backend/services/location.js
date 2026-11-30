import User from "../model/user.js";
import { ipHash } from "./protection.js";
import { geolocationIp, lookupCountry } from "./ip-location.js";
import { countryLanguages } from "../config/moderation.js";
import { subscriptionJson } from "./subscriptions.js";
const supported = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;
export function chooseLanguage(country, browser = "") {
  const choices = countryLanguages[country] || [];
  const candidates = browser.split(",").map(value => value.split(";")[0].trim().split("-")[0].toLowerCase()).filter(value => supported.test(value));
  const compatible = candidates.find(value => choices.includes(value));
  return compatible || choices[0] || candidates[0] || "en";
}
export async function refreshLocation(req, config) {
  if (!req.user) return req.user;
  const ip = geolocationIp(req, config);
  const profileFields = () => req.user.toObject?.() ?? req.user;
  const withoutLocation = () => ({ ...profileFields(), country: "", inferredLanguage: "" });
  if (!config.ipinfoToken || !ip) return withoutLocation();
  // Recheck values cached before we started looking up the Railway edge's client IP.
  const hash = ipHash(`ipinfo-lite:v2:${ip}`, config.ipHashSecret);
  if (req.user.locationIpHash === hash && Date.now() - new Date(req.user.locationDetectedAt || 0).getTime() < 86400000) return req.user;
  try {
    const location = await lookupCountry(ip, config.ipinfoToken);
    if (!location) return withoutLocation();
    const fields = { country: location.code, inferredLanguage: chooseLanguage(location.code, req.get("accept-language")), locationIpHash: hash, locationDetectedAt: new Date() };
    const updated = await User.findByIdAndUpdate(req.user._id, { $set: fields }, { returnDocument: "after" });
    return updated || { ...profileFields(), ...fields };
  } catch { return withoutLocation(); }
}
export function publicProfile(user, config) {
  return { id: String(user._id), email: user.email, name: user.name, picture: user.picture || user.googlePicture || "", username: user.username,
    country: user.country || "", displayCountry: user.displayCountry !== false, language: user.preferredLanguage || user.inferredLanguage || "en",
    preferredLanguage: user.preferredLanguage || "", isAdmin: config.adminEmails?.includes(user.email?.toLowerCase()) || false,
    theme: user.theme === "dark" ? "dark" : "light", themeCustomized: Boolean(user.themeCustomized), themeUpdatedAt: user.themeUpdatedAt || null,
    subscription: subscriptionJson(user) };
}
