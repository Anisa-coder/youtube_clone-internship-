import test from "node:test";
import assert from "node:assert/strict";
import { findProfanity, findSpam, normalizeText, extractLinks, validateLink, checkLinks, publicIp } from "../services/protection.js";
import { chooseLanguage } from "../services/location.js";
test("Unicode spam and English block terms reject abuse without matching inside harmless words", () => {
  assert.equal(findProfanity("class assignment"), null);
  assert.equal(findProfanity("sh1t"), "shit");
  assert.equal(findSpam("hello 世界 👋"), null);
  assert.equal(findSpam("😀".repeat(8)), "repeated_characters");
  assert.equal(findSpam("!".repeat(20)), "repeated_characters");
  assert.equal(normalizeText("  Ｈｅｌｌｏ   世界  "), "hello 世界");
});
test("unsafe schemes and local links are rejected before reputation checks", async () => {
  assert.equal(extractLinks("visit javascript:alert(1)").length, 1);
  assert.throws(() => validateLink("javascript:alert(1)"));
  assert.throws(() => validateLink("https://127.0.0.1/admin"));
  assert.throws(() => validateLink("https://bit.ly/abc"));
  assert.equal(await checkLinks({}, ["https://example.com"]), "UNSAFE_LINK");
});
test("country language uses compatible browser language and rejects private IP", () => {
  assert.equal(chooseLanguage("IN", "bn-IN,bn;q=0.8"), "bn");
  assert.equal(chooseLanguage("IN", "es-ES"), "hi");
  assert.equal(publicIp("10.0.0.1"), false);
  assert.equal(publicIp("8.8.8.8"), true);
});
