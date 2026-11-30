import { toast } from "sonner";
import { ApiError } from "@/lib/api";

export function notifyError(cause: unknown, fallback: string): string {
  const message = cause instanceof Error ? cause.message : fallback;
  const warning = cause instanceof ApiError && (
    cause.status === 409 || cause.status === 422 || cause.status === 429 ||
    cause.captchaRequired || cause.code.startsWith("CAPTCHA_")
  );
  const description = cause instanceof ApiError && cause.retryAfterSeconds > 0
    ? "Try again in " + cause.retryAfterSeconds + " seconds."
    : undefined;
  if (warning) toast.warning(message, { description });
  else toast.error(message, { description });
  return message;
}

export function notifyWarning(message: string) {
  toast.warning(message);
}

export function notifySuccess(message: string) {
  toast.success(message);
}
