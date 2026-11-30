"use client";

import { useState } from "react";
import { avatarUrl } from "@/lib/api";

export default function ChannelAvatar({ name, picture, className = "avatar" }: { name: string; picture?: string; className?: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const source = picture ? avatarUrl(picture) : "";
  return <div className={`${className} channel-avatar`} aria-hidden="true">
    {source && source !== failedUrl
      // User pictures can be uploaded locally or provided by the sign-in service.
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={source} alt="" onError={() => setFailedUrl(source)} />
      : <span>{name.charAt(0).toUpperCase() || "U"}</span>}
  </div>;
}
