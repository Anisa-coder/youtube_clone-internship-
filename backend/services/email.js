import EmailOutbox from "../model/email-outbox.js";
import BillingRecord from "../model/billing-record.js";
import User from "../model/user.js";
import { queueConfirmationEmail } from "./billing.js";

export async function recoverEmailOutbox(config) {
  if (!config.resendApiKey || !config.emailFrom) return;
  const recoverable = await BillingRecord.find({ status: "paid", emailStatus: { $in: ["pending", "failed"] } }).sort({ createdAt: 1 }).limit(20);
  for (const record of recoverable) {
    if (await EmailOutbox.exists({ billingRecord: record._id })) continue;
    const user = await User.findById(record.user);
    if (user?.email) await queueConfirmationEmail(config, record, user);
  }
  const jobs = await EmailOutbox.find({ status: { $in: ["pending", "failed"] }, nextAttemptAt: { $lte: new Date() }, attempts: { $lt: 8 } }).sort({ createdAt: 1 }).limit(20);
  for (const job of jobs) {
    const claimed = await EmailOutbox.findOneAndUpdate({ _id: job._id, status: job.status }, { $set: { status: "sending" }, $inc: { attempts: 1 } }, { returnDocument: "after" });
    if (!claimed) continue;
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST", signal: AbortSignal.timeout(10000),
        headers: { Authorization: `Bearer ${config.resendApiKey}`, "Content-Type": "application/json", "Idempotency-Key": job.idempotencyKey },
        body: JSON.stringify({ from: config.emailFrom, to: [job.to], subject: job.subject, html: job.html, text: job.text, reply_to: config.supportEmail || undefined }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || `Resend failed (${response.status})`);
      await Promise.all([
        EmailOutbox.updateOne({ _id: job._id }, { $set: { status: "sent", providerId: payload.id || "", lastError: "" } }),
        BillingRecord.updateOne({ _id: job.billingRecord }, { $set: { emailStatus: "sent", emailId: payload.id || "", emailError: "" } }),
      ]);
    } catch (error) {
      const delay = Math.min(24 * 60, 2 ** claimed.attempts) * 60000;
      await Promise.all([
        EmailOutbox.updateOne({ _id: job._id }, { $set: { status: "failed", lastError: error.message, nextAttemptAt: new Date(Date.now() + delay) } }),
        BillingRecord.updateOne({ _id: job.billingRecord }, { $set: { emailStatus: "failed", emailError: error.message } }),
      ]);
    }
  }
}
