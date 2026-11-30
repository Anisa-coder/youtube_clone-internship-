"use client";

import { useSyncExternalStore } from "react";
import { formatTimestamp } from "@/lib/format-timestamp";
import { formatRelativeTime } from "@/lib/relative-time";

// Share a clock across video cards, comments, and replies.
const listeners = new Set<() => void>();
let now: number | null = null;
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (timer === undefined) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      for (const notify of listeners) notify();
    }, 15_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      clearInterval(timer);
      timer = undefined;
      now = null;
    }
  };
}

export default function RelativeTime({ value }: { value: string }) {
  const current = useSyncExternalStore(subscribe, () => now, () => null);
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;

  return <time dateTime={value} title={current === null ? undefined : formatTimestamp(value)}>
    {current === null ? null : formatRelativeTime(timestamp, current)}
  </time>;
}
