"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type BillingRecord } from "@/lib/api";
import { notifyError } from "@/lib/notify";

type InvoicePayload = { record: BillingRecord; seller: { name?: string; address?: string; taxId?: string; supportEmail?: string }; customer: { name?: string; email?: string } };

export default function Invoice({ recordId }: { recordId: string }) {
  const [invoice, setInvoice] = useState<InvoicePayload | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<InvoicePayload>(`/api/me/billing/${recordId}`).then(setInvoice).catch(cause => setError(notifyError(cause, "Could not load invoice."))); }, [recordId]);
  if (error) return <p className="state-message" role="alert">{error}</p>;
  if (!invoice) return <p className="state-message">Loading invoice…</p>;
  const { record, seller, customer } = invoice;
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: record.currency }).format(record.amountInPaise / 100);
  return <article className="invoice-sheet">
    <header><div><h1>Invoice & receipt</h1><p>{record.invoiceNumber}</p></div><button type="button" onClick={() => window.print()}>Print</button></header>
    <div className="invoice-parties"><section><h2>Seller</h2><p>{seller.name || "Seller details pending"}</p><p>{seller.address}</p><p>{seller.taxId}</p></section><section><h2>Billed to</h2><p>{customer.name}</p><p>{customer.email}</p></section></div>
    <dl><div><dt>Plan</dt><dd>{record.tier}</dd></div><div><dt>Billing term</dt><dd>{record.billingInterval}</dd></div><div><dt>Transaction</dt><dd>{record.kind}</dd></div><div><dt>Status</dt><dd>{record.status}</dd></div><div><dt>Payment ID</dt><dd>{record.paymentId || "—"}</dd></div><div><dt>Order ID</dt><dd>{record.orderId || "—"}</dd></div><div><dt>Subscription ID</dt><dd>{record.subscriptionId || "—"}</dd></div><div><dt>Validity</dt><dd>{record.startsAt ? new Date(record.startsAt).toLocaleDateString("en-IN") : "—"} – {record.expiresAt ? new Date(record.expiresAt).toLocaleDateString("en-IN") : "—"}</dd></div><div><dt>Total</dt><dd><strong>{money}</strong></dd></div></dl>
    <footer><p>Support: {seller.supportEmail || "Contact the site administrator"}</p><Link href="/profile/subscription">Back to subscription</Link></footer>
  </article>;
}
