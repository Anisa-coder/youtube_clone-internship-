import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { mediaUrl, type Video } from "@/lib/api";
import ChannelAvatar from "@/components/channel-avatar";
import RelativeTime from "@/components/relative-time";

export default function VideoCard({ video }: { video: Video }) {
  const ready = video.processingStatus === "ready";
  const thumbnail = <>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={mediaUrl(video.thumbnailUrl)} alt="" />
    {!ready && <span className={`video-card-status${video.processingStatus === "failed" ? " is-failed" : ""}`}>
      {video.processingStatus !== "failed" && <LoaderCircle className="processing-spinner" aria-hidden="true" />}
      {video.processingStatus === "failed" ? "Processing failed" : "Preparing video"}
    </span>}
  </>;

  return <article className="video-card">
    {ready
      ? <Link className="thumbnail" href={`/watch/${video.id}`} aria-label={video.name}>{thumbnail}</Link>
      : <div className="thumbnail is-processing" aria-label={`${video.name} is being prepared`}>{thumbnail}</div>}
    <div className="video-info">
      <ChannelAvatar name={video.channel.name} picture={video.channel.picture} />
      <div><h2>{ready ? <Link href={`/watch/${video.id}`}>{video.name}</Link> : video.name}</h2><p>{video.channel.name}</p><p><RelativeTime value={video.createdAt} /></p></div>
    </div>
  </article>;
}
