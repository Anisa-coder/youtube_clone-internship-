import type { Metadata } from "next";
import SecurityCenter from "@/components/security-center";

export const metadata: Metadata = { title: "Account security — YouTube" };

export default function SecurityPage() {
  return <main className="content profile-page"><SecurityCenter /></main>;
}
