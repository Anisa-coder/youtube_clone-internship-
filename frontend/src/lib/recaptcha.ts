import { api, ApiError } from "./api";
type CaptchaWindow = Window & { grecaptcha?: { ready: (cb: () => void) => void; execute: (key: string, options: { action: string }) => Promise<string> } };
let loading: Promise<void> | null = null;
let captchaUntil = 0;
async function token(siteKey: string, action: string) {
  if (!siteKey) throw new Error("reCAPTCHA is unavailable. Please try again later.");
  if (!loading) loading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Could not load reCAPTCHA."));
    document.head.appendChild(script);
  });
  await loading;
  const captcha = (window as CaptchaWindow).grecaptcha;
  if (!captcha) throw new Error("reCAPTCHA is unavailable.");
  return new Promise<string>((resolve, reject) => captcha.ready(() => captcha.execute(siteKey, { action }).then(resolve, reject)));
}
export async function protectedWrite<T>(path: string, body: Record<string, unknown>, method: "POST" | "PATCH", action: string): Promise<T> {
  const requestId = crypto.randomUUID();
  const send = (captchaToken?: string) => api<T>(path, { method, body: JSON.stringify({ ...body, requestId, ...(captchaToken ? { captchaToken } : {}) }) });
  if (Date.now() < captchaUntil) {
    const services = await api<{ recaptchaSiteKey: string }>("/api/comment-services");
    return send(await token(services.recaptchaSiteKey, action));
  }
  try { return await send(); }
  catch (error) {
    if (!(error instanceof ApiError) || !error.captchaRequired || error.code !== "CAPTCHA_REQUIRED") throw error;
    const services = await api<{ recaptchaSiteKey: string }>("/api/comment-services");
    captchaUntil = Date.now() + 600000;
    return send(await token(services.recaptchaSiteKey, action));
  }
}
