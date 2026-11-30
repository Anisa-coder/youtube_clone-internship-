import Counter from "../model/counter.js";
import BillingRecord from "../model/billing-record.js";
import EmailOutbox from "../model/email-outbox.js";
import User from "../model/user.js";
import { addBillingInterval } from "./subscriptions.js";

export async function nextInvoiceNumber(config, now = new Date()) {
  const year = now.getUTCFullYear();
  const counter = await Counter.findOneAndUpdate({ _id: `invoice:${year}` }, { $inc: { value: 1 } }, { upsert: true, returnDocument: "after" });
  return `${config.invoicePrefix}-${year}-${String(counter.value).padStart(6, "0")}`;
}

export function billingJson(record) {
  return {
    id: String(record._id), invoiceNumber: record.invoiceNumber, kind: record.kind, fromTier: record.fromTier || null, tier: record.tier, billingInterval: record.billingInterval || "monthly",
    amountInPaise: record.amountInPaise, currency: record.currency, status: record.status, paymentId: record.paymentId || null,
    orderId: record.orderId || null, subscriptionId: record.providerSubscriptionId || null, startsAt: record.startsAt,
    expiresAt: record.expiresAt, nextRenewalAt: record.nextRenewalAt, autoRenew: record.autoRenew,
    failureReason: record.failureReason || "", emailStatus: record.emailStatus, emailError: record.emailError || "", createdAt: record.createdAt,
  };
}

export async function createBillingRecord(config, input) {
  const invoiceNumber = await nextInvoiceNumber(config);
  return BillingRecord.create({
    ...input, invoiceNumber,
    sellerSnapshot: { name: config.sellerName, address: config.sellerAddress, taxId: config.sellerTaxId, supportEmail: config.supportEmail },
    customerSnapshot: { name: input.userName || "", email: input.userEmail || "" },
  });
}

function emailBody(config, record, user) {
  const amount = new Intl.NumberFormat("en-IN", { style: "currency", currency: record.currency }).format(record.amountInPaise / 100);
  const invoiceUrl = `${config.frontendUrl.replace(/\/$/, "")}/profile/subscription/invoices/${record._id}`;
  const validity = `${new Date(record.startsAt).toLocaleDateString("en-IN")} to ${new Date(record.expiresAt).toLocaleDateString("en-IN")}`;
  const lines = [`Invoice: ${record.invoiceNumber}`, `Plan: ${record.tier} (${record.billingInterval || "monthly"})`, `Amount: ${amount}`, `Validity: ${validity}`, `Payment ID: ${record.paymentId || "Pending"}`, `Subscription ID: ${record.providerSubscriptionId || "Pending"}`, `Support: ${config.supportEmail || "Contact the site administrator"}`, `Receipt: ${invoiceUrl}`];
  return {
    subject: `${record.kind === "renewal" ? "Subscription renewed" : "Subscription confirmed"} — ${record.invoiceNumber}`,
    text: `Hello ${user.name || "there"},\n\n${lines.join("\n")}\n`,
    html: `<h1>Subscription confirmed</h1><p>Hello ${escapeHtml(user.name || "there")},</p><ul>${lines.slice(0, -1).map(line => `<li>${escapeHtml(line)}</li>`).join("")}</ul><p><a href="${escapeHtml(invoiceUrl)}">View invoice and receipt</a></p>`,
  };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));
}

export async function queueConfirmationEmail(config, record, user) {
  if (!config.resendApiKey || !config.emailFrom) {
    await BillingRecord.updateOne({ _id: record._id }, { $set: { emailStatus: "failed", emailError: "Email service is not configured" } });
    return;
  }
  const content = emailBody(config, record, user);
  await EmailOutbox.findOneAndUpdate(
    { billingRecord: record._id },
    { $setOnInsert: { billingRecord: record._id, to: user.email, ...content, idempotencyKey: `billing-confirmation/${record._id}` } },
    { upsert: true, returnDocument: "after" },
  );
}

export async function finalizePaidRecord(config, record, { paymentId, orderId = "", startsAt, expiresAt, nextRenewalAt, autoRenew = true }) {
  if (record.status === "paid") return record;
  const start = startsAt ? new Date(startsAt) : new Date();
  const expiry = expiresAt ? new Date(expiresAt) : addBillingInterval(start, record.billingInterval || "monthly");
  const updated = await BillingRecord.findOneAndUpdate(
    { _id: record._id, status: { $ne: "paid" } },
    { $set: { status: "paid", paymentId, orderId, startsAt: start, expiresAt: expiry, nextRenewalAt: nextRenewalAt ? new Date(nextRenewalAt) : expiry, autoRenew, failureReason: "" } },
    { returnDocument: "after" },
  );
  if (!updated) return BillingRecord.findById(record._id);
  const user = await User.findById(updated.user);
  const isScheduled = updated.kind === "downgrade" && start > new Date();
  if (isScheduled) {
    await User.updateOne({ _id: user._id }, { $set: { "subscription.pendingTier": updated.tier, "subscription.pendingBillingInterval": updated.billingInterval || "monthly", "subscription.pendingSubscriptionId": updated.providerSubscriptionId } });
  } else {
    await User.updateOne({ _id: user._id }, { $set: {
      "subscription.tier": updated.tier, "subscription.status": "active", "subscription.provider": "razorpay",
      "subscription.billingInterval": updated.billingInterval || "monthly", "subscription.pendingBillingInterval": null,
      "subscription.startsAt": start, "subscription.expiresAt": expiry, "subscription.nextRenewalAt": updated.nextRenewalAt,
      "subscription.autoRenew": autoRenew, "subscription.cancelAtPeriodEnd": false,
      "subscription.providerSubscriptionId": updated.providerSubscriptionId,
    } });
  }
  await queueConfirmationEmail(config, updated, user);
  return updated;
}
