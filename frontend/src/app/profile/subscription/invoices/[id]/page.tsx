import type { Metadata } from "next";
import Invoice from "@/components/invoice";

export const metadata: Metadata = { title: "Invoice — YouTube" };
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <main className="content profile-page"><Invoice recordId={id} /></main>;
}
