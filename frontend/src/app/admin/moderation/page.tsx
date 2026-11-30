import type { Metadata } from "next";
import Moderation from "@/components/moderation";

export const metadata: Metadata = { title: "Moderation — Admin" };
export default function AdminModerationPage() {
  return <div className="moderation-page"><Moderation /></div>;
}
