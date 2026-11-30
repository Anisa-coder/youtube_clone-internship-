import test from "node:test";
import assert from "node:assert/strict";
import { generateOtp, loginClient, loginTheme, otpHash, publicLoginRecord, securityHash } from "../services/login-security.js";

test("login theme follows the 05:00 to 12:00 IST window", () => {
  assert.equal(loginTheme(new Date("2026-01-01T23:29:59.000Z")), "dark");
  assert.equal(loginTheme(new Date("2026-01-01T23:30:00.000Z")), "light");
  assert.equal(loginTheme(new Date("2026-01-02T06:29:59.000Z")), "light");
  assert.equal(loginTheme(new Date("2026-01-02T06:30:00.000Z")), "dark");
});

test("login client metadata is normalized and sensitive identifiers are hashed", () => {
  const client = loginClient("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36");
  assert.equal(client.browser, "Chrome");
  assert.equal(client.browserVersion, "140.0");
  assert.equal(client.operatingSystem, "Windows");
  assert.equal(client.operatingSystemVersion, "10");
  assert.equal(client.deviceType, "Desktop");
  const first = securityHash("192.0.2.1", "secret");
  assert.equal(first, securityHash("192.0.2.1", "secret"));
  assert.notEqual(first, securityHash("192.0.2.2", "secret"));
  assert.equal(first.length, 64);
});

test("OTP codes are six digits and stored as challenge-bound hashes", () => {
  const code = generateOtp();
  assert.match(code, /^\d{6}$/);
  assert.equal(otpHash("challenge-a", code, "secret"), otpHash("challenge-a", code, "secret"));
  assert.notEqual(otpHash("challenge-a", code, "secret"), otpHash("challenge-b", code, "secret"));
});

test("public login records expose requested activity but not hashes or raw user agents", () => {
  const record = publicLoginRecord({
    _id: "record-1", loggedInAt: new Date("2026-01-02T06:30:00.000Z"), provider: "google", status: "verified",
    theme: "dark", themeSource: "login_time", ipAddress: "203.0.113.4", browser: "Chrome", browserVersion: "140",
    operatingSystem: "Windows", operatingSystemVersion: "11", deviceType: "Desktop", city: "Kolkata", country: "India",
    ipHash: "private", sessionHash: "private", userAgent: "private",
  });
  assert.equal(record.id, "record-1");
  assert.equal(record.ipAddress, "203.0.113.4");
  assert.equal(record.city, "Kolkata");
  assert.equal("ipHash" in record, false);
  assert.equal("sessionHash" in record, false);
  assert.equal("userAgent" in record, false);
});
