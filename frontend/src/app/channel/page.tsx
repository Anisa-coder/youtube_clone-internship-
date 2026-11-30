import type { Metadata } from "next";
import Channel from "@/components/channel";

export const metadata: Metadata = {
  title: "Your channel — YouTube",
  description: "Manage your channel and upload videos.",
};

export default function ChannelPage() {
  return <main className="content channel-page"><Channel /></main>;
}
