import test from "node:test";
import assert from "node:assert/strict";
import { requestMachineTranslation } from "../services/translation.js";

test("self-hosted translation sends plain text and retains source detection", async () => {
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = async (url, options) => {
    called = true;
    assert.equal(url, "http://127.0.0.1:5001/translate");
    assert.equal(options.method, "POST");
    assert.deepEqual(JSON.parse(options.body), { q: "Bonjour", source: "auto", target: "en", format: "text" });
    return { ok: true, json: async () => ({ translatedText: "Hello", detectedLanguage: { language: "fr" } }) };
  };
  try {
    const result = await requestMachineTranslation({ libreTranslateUrl: "http://127.0.0.1:5001" }, "Bonjour", "en");
    assert.equal(result.translatedText, "Hello");
    assert.equal(result.detectedLanguage.language, "fr");
    assert.equal(called, true);
  } finally { globalThis.fetch = original; }
});

test("translation service failures do not return a fabricated translation", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false });
  try {
    await assert.rejects(requestMachineTranslation({ libreTranslateUrl: "http://127.0.0.1:5001" }, "Hello", "fr"), /TRANSLATION_UNAVAILABLE/);
  } finally { globalThis.fetch = original; }
});
