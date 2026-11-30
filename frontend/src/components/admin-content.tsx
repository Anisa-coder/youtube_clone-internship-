"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, type Advertisement, type Course } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";

export default function AdminContent() {
  const [ads, setAds] = useState<Advertisement[]>([]), [courses, setCourses] = useState<Course[]>([]), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function load() { const [adResult, courseResult] = await Promise.all([api<{ items: Advertisement[] }>("/api/admin/advertisements"), api<{ items: Course[] }>("/api/admin/courses")]); setAds(adResult.items); setCourses(courseResult.items); }
  useEffect(() => { load().catch(cause => setError(notifyError(cause, "Could not load content controls."))); }, []);
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); const body = new FormData(event.currentTarget);
    try { await api("/api/admin/advertisements", { method: "POST", body }); event.currentTarget.reset(); await load(); notifySuccess("Advertisement uploaded. Activate it when ready."); }
    catch (cause) { setError(notifyError(cause, "Could not upload advertisement.")); } finally { setBusy(false); }
  }
  async function setAd(ad: Advertisement, active: boolean) { setBusy(true); try { await api(`/api/admin/advertisements/${ad.id}`, { method: "PATCH", body: JSON.stringify({ active }) }); await load(); } catch (cause) { setError(notifyError(cause, "Could not update advertisement.")); } finally { setBusy(false); } }
  async function setCourse(course: Course, status: "draft" | "published") { setBusy(true); try { await api(`/api/admin/courses/${course.id}`, { method: "PATCH", body: JSON.stringify({ status }) }); await load(); } catch (cause) { setError(notifyError(cause, "Could not moderate premium course.")); } finally { setBusy(false); } }
  return <section className="admin-content"><header><h1>Content & advertising</h1><p>Moderate exclusive premium courses and choose the single pre-roll shown to Free viewers.</p></header>{error && <p className="account-form-message is-error" role="alert">{error}</p>}
    <section><h2>Pre-roll advertisements</h2><form onSubmit={upload}><fieldset disabled={busy}><label className="account-field">Advertisement title<input name="title" required maxLength={100} /></label><label className="account-field">Video (maximum 30 seconds)<input name="video" type="file" accept="video/mp4,video/webm" required /></label><button className="account-action-button">Upload advertisement</button></fieldset></form><div className="managed-course-list">{ads.map(ad => <article key={ad.id}><div><span>{ad.active ? "Active" : "Inactive"}</span><h3>{ad.title}</h3><p>{Math.round(ad.durationSeconds)} seconds</p></div><button disabled={busy} onClick={() => void setAd(ad, !ad.active)}>{ad.active ? "Disable" : "Activate"}</button></article>)}</div></section>
    <section><h2>Premium course moderation</h2><div className="managed-course-list">{courses.map(course => <article key={course.id}><div><span>{course.status}</span><h3>{course.title}</h3><p>{course.channel.name} · {course.lessons.length} lessons</p></div><button disabled={busy} onClick={() => void setCourse(course, course.status === "published" ? "draft" : "published")}>{course.status === "published" ? "Unpublish" : "Publish"}</button></article>)}</div></section>
  </section>;
}
