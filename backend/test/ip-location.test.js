import test from "node:test";
import assert from "node:assert/strict";
import { geolocationIp, lookupCountry } from "../services/ip-location.js";
import { refreshLocation } from "../services/location.js";
import { ipHash } from "../services/protection.js";
import User from "../model/user.js";

test("Railway geolocation uses the edge client address and rejects invalid or private values", () => {
  const req = { ip: "8.8.8.8", get: () => "::FFFF:1.1.1.1" };
  assert.equal(geolocationIp(req, { railwayPublicIngress: true }), "1.1.1.1");
  assert.equal(geolocationIp(req, {}), "8.8.8.8");
  for (const header of [undefined, "192.168.0.1", "1.1.1.1, 8.8.8.8"]) {
    assert.equal(geolocationIp({ ...req, get: () => header }, { railwayPublicIngress: true }), "");
  }
});

test("profile refresh replaces country results cached by the old IP lookup", async t => {
  const config = { railwayPublicIngress: true, ipinfoToken: "test-token", ipHashSecret: "test-secret" };
  const user = { _id: "user", country: "SG", locationIpHash: ipHash("8.8.8.8", config.ipHashSecret), locationDetectedAt: new Date() };
  const req = { user, ip: "8.8.8.8", get: name => name === "x-real-ip" ? "1.1.1.1" : "en" };
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({ country_code: "AU", country: "Australia" }));
  t.mock.method(User, "findByIdAndUpdate", async (_id, update) => ({ ...user, ...update.$set }));

  const updated = await refreshLocation(req, config);
  assert.equal(updated.country, "AU");
  assert.equal(await refreshLocation({ ...req, user: updated }, config), updated);
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal((await refreshLocation({ ...req, get: () => undefined }, config)).country, "");
});

test("IPinfo Lite looks up the specified address and keeps the token out of the URL", async t => {
  const fetchMock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.ipinfo.io/lite/1.1.1.1");
    assert.equal(options.headers.Authorization, "Bearer test-token");
    return Response.json({ country_code: "AU", country: "Australia" });
  });
  assert.deepEqual(await lookupCountry("1.1.1.1", "test-token"), { code: "AU", name: "Australia" });
  assert.equal(await lookupCountry("127.0.0.1", "test-token"), null);
  assert.equal(fetchMock.mock.callCount(), 1);
  fetchMock.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  assert.equal(await lookupCountry("1.1.1.1", "test-token"), null);
});
