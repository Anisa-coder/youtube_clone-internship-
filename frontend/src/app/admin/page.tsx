import type { Metadata } from "next";
import Link from "next/link";
import { FileClock, ReceiptText, ShieldCheck } from "lucide-react";

export const metadata: Metadata = { title: "Admin — YouTube" };

export default function AdminPage() {
  return <section className="admin-overview">
    <h1>Admin overview</h1>
    <p>Review reports and platform activity.</p>
    <div className="admin-cards">
      <Link href="/admin/moderation"><ShieldCheck size={25} aria-hidden="true" /><h2>Moderation</h2><p>Review comment reports, translations, and moderation history.</p></Link>
      <Link href="/admin/download-logs"><FileClock size={25} aria-hidden="true" /><h2>Download logs</h2><p>Review completed, failed, and blocked downloads.</p></Link>
      <Link href="/admin/subscription-logs"><ReceiptText size={25} aria-hidden="true" /><h2>Subscription logs</h2><p>Review subscription and billing activity.</p></Link>
    </div>
  </section>;
}
