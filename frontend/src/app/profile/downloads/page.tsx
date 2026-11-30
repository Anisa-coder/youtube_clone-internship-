import type { Metadata } from "next";
import Downloads from "@/components/downloads";

export const metadata: Metadata = { title: "Downloads — YouTube" };
export default function DownloadsPage() { return <main className="content profile-page"><Downloads /></main>; }
