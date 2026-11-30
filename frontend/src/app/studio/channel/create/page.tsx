import type { Metadata } from "next";
import ChannelForm from "@/components/channel-form";

export const metadata: Metadata = { title: "Create your channel — Creator Studio" };

export default function StudioCreateChannelPage() {
  return <div className="account-container">
    <header className="account-heading"><h1>Set up your channel</h1><p>Choose your channel name and handle to start uploading.</p></header>
    <ChannelForm returnTo="/studio" />
  </div>;
}
