import type { Metadata } from "next";
import Meetings from "@/components/meetings";

export const metadata: Metadata = { title: "Meeting room", robots: { index: false, follow: false } };

export default async function MeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Meetings roomId={id} />;
}
