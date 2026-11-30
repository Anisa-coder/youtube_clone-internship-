import type { Metadata } from "next";
import Channel from "@/components/channel";

export const metadata: Metadata = { title: "Creator Studio — YouTube" };

export default function StudioPage() {
  return <Channel studio />;
}
