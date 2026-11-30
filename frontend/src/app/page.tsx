"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import VideoCard from "@/components/video-card";
import { notifyError } from "@/lib/notify";
import { api, type Page, type Video, type VideoCategory } from "@/lib/api";

function VideoFeed({ query, categoryId }: { query: string; categoryId: string }) {
  const [videos, setVideos] = useState<Video[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api<Page<Video>>(`/api/videos?page=${page}&limit=20${query ? `&q=${encodeURIComponent(query)}` : ""}${categoryId ? `&categoryId=${encodeURIComponent(categoryId)}` : ""}`)
      .then(result => { if (active) { setVideos(previous => page === 1 ? result.items : [...previous, ...result.items]); setTotal(result.total); setError(""); } })
      .catch(error => { if (active) setError(notifyError(error, "Could not load videos.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, query, categoryId]);

  return <>
    <h1 className="section-heading">{query ? `Search results for “${query}”` : "Latest videos"}</h1>
    {error && <p role="alert" className="account-form-message is-error">{error}</p>}
    {loading && <p className="state-message">Loading videos…</p>}
    {!loading && !error && videos.length === 0 && <p className="state-message">{query ? "No videos matched your search." : categoryId ? "No videos in this category." : "No videos have been uploaded yet."}</p>}
    <div className="video-grid">{videos.map(video => <VideoCard key={video.id} video={video} />)}</div>
    {!loading && videos.length < total && <button className="load-more" onClick={() => { setLoading(true); setPage(current => current + 1); }}>Load more</button>}
  </>;
}

function HomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = searchParams.get("q")?.trim() || "";
  const categoryId = searchParams.get("categoryId")?.trim() || "";
  const [categories, setCategories] = useState<VideoCategory[]>([]);
  useEffect(() => { let active = true; api<{ items: VideoCategory[] }>("/api/categories").then(result => { if (active) setCategories(result.items); }).catch(() => undefined); return () => { active = false; }; }, []);
  const selectCategory = (id: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (id) params.set("categoryId", id); else params.delete("categoryId");
    router.push(params.size ? `/?${params}` : "/");
  };
  return <main className="content home-page">
    <div className="topic-row" role="group" aria-label="Video categories"><button type="button" className={!categoryId ? "selected" : ""} aria-pressed={!categoryId} onClick={() => selectCategory("")}>All</button>{categories.map(category => <button key={category.id} type="button" className={categoryId === category.id ? "selected" : ""} aria-pressed={categoryId === category.id} onClick={() => selectCategory(category.id)}>{category.name}{category.custom && category.owner ? ` · @${category.owner.handle}` : ""}</button>)}</div>
    <VideoFeed key={`${query}:${categoryId}`} query={query} categoryId={categoryId} />
  </main>;
}

export default function HomePage() {
  return <Suspense fallback={<main className="content home-page"><p className="state-message">Loading videos…</p></main>}><HomeContent /></Suspense>;
}
