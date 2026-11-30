import test from "node:test";
import assert from "node:assert/strict";
import { verifyCaptcha, checkLinks } from "../services/protection.js";
const config = { recaptchaSiteKey: "site", recaptchaSecretKey: "secret", recaptchaHostnames: ["localhost"] };
test("reCAPTCHA requires the right action and host, and rejects old or low-score tokens", async () => {
  const original = globalThis.fetch;
  let result = { success: true, score: 0.9, action: "comment_post", hostname: "localhost", challenge_ts: new Date().toISOString() };
  globalThis.fetch = async () => ({ ok: true, json: async () => result });
  try {
    assert.equal((await verifyCaptcha(config, "token", "comment_post")).ok, true);
    assert.equal((await verifyCaptcha(config, "token", "comment_edit")).ok, false);
    result = { ...result, hostname: "evil.example" };
    assert.equal((await verifyCaptcha(config, "token", "comment_post")).ok, false);
    result = { ...result, hostname: "localhost", challenge_ts: new Date(Date.now() - 180000).toISOString() };
    assert.equal((await verifyCaptcha(config, "token", "comment_post")).ok, false);
    result = { ...result, challenge_ts: new Date().toISOString(), score: 0.2 };
    assert.equal((await verifyCaptcha(config, "token", "comment_post")).code, "CAPTCHA_LOW_SCORE");
    result = { ...result, score: 0.9, "error-codes": ["Over free quota."] };
    assert.equal((await verifyCaptcha(config, "token", "comment_post")).ok, false);
  } finally { globalThis.fetch = original; }
});
test("local link allowlist blocks unapproved hosts without external requests", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("unexpected network request"); };
  try {
    assert.equal(await checkLinks({}, ["https://example.com"]), "UNSAFE_LINK");
    assert.equal(await checkLinks({}, ["https://127.0.0.1/admin"]), "UNSAFE_LINK");
    assert.equal(await checkLinks({}, []), null);
  } finally { globalThis.fetch = original; }
});
