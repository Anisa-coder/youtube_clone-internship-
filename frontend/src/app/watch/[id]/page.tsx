import type { Metadata } from "next";
import WatchContent from "@/components/watch-content";

type WatchPageProps = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: "Watch video — YouTube" };

export default async function WatchPage({ params }: WatchPageProps) {
  const { id } = await params;
  return <main className="content watch-page"><WatchContent videoId={id} /></main>;
}
