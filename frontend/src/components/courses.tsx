"use client";

import { useEffect, useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { BookOpen, CheckCircle2 } from "lucide-react";
import { api, mediaUrl, type Course, type Page } from "@/lib/api";
import { notifyError, notifySuccess } from "@/lib/notify";

function CourseCard({ course }: { course: Course }) {
  return <article className="course-card">
    <Link href={`/courses/${course.id}`}>
      <div className="course-cover">{course.thumbnailUrl ? <Image src={mediaUrl(course.thumbnailUrl)} alt="" fill sizes="(max-width: 700px) 100vw, 320px" unoptimized /> : <BookOpen size={44} aria-hidden="true" />}</div>
      <div className="course-card-copy"><span>{course.lessons.length} lessons</span><h2>{course.title}</h2><p>{course.description || "A members-only premium course."}</p><small>{course.channel.name}</small></div>
    </Link>
  </article>;
}

export function CourseCatalog() {
  const [courses, setCourses] = useState<Course[]>([]), [error, setError] = useState(""), [loading, setLoading] = useState(true);
  useEffect(() => { api<Page<Course>>("/api/courses?page=1&limit=50").then(result => setCourses(result.items)).catch(cause => setError(notifyError(cause, "Could not load premium courses."))).finally(() => setLoading(false)); }, []);
  return <main className="content course-page"><header className="course-heading"><span>Paid member library</span><h1>Premium Courses</h1><p>Structured lessons from creators, available with Bronze, Silver, or Gold.</p></header>
    {loading && <p className="state-message">Loading premium courses…</p>}{error && <p className="account-form-message is-error" role="alert">{error}</p>}
    {!loading && !error && !courses.length && <p className="state-message">No published premium courses yet.</p>}
    <div className="course-grid">{courses.map(course => <CourseCard key={course.id} course={course} />)}</div>
  </main>;
}

export function CourseDetail({ courseId }: { courseId: string }) {
  const [course, setCourse] = useState<Course | null>(null), [error, setError] = useState("");
  useEffect(() => { api<{ course: Course }>(`/api/courses/${courseId}`).then(result => setCourse(result.course)).catch(cause => setError(notifyError(cause, "Could not load this premium course."))); }, [courseId]);
  if (error) return <main className="content"><p className="account-form-message is-error" role="alert">{error}</p></main>;
  if (!course) return <main className="content"><p className="state-message">Loading premium course…</p></main>;
  return <main className="content course-detail"><Link className="back-link" href="/courses">← All premium courses</Link><header><div><span>Exclusive premium course · {course.lessons.length} lessons</span><h1>{course.title}</h1><p>{course.description || "No premium course description."}</p><strong>By {course.channel.name}</strong></div>{course.thumbnailUrl && <Image src={mediaUrl(course.thumbnailUrl)} alt="" width={520} height={292} unoptimized />}</header>
    <ol className="lesson-list">{course.lessons.map((lesson, index) => <li key={lesson.video.id}><Link href={`/watch/${lesson.video.id}?course=${course.id}`}><span>{String(index + 1).padStart(2, "0")}</span><div><strong>{lesson.title || lesson.video.name}</strong><small>{Math.max(1, Math.ceil(lesson.video.durationSeconds / 60))} min</small></div>{lesson.completed && <CheckCircle2 aria-label="Completed" />}</Link></li>)}</ol>
  </main>;
}

export function StudioCourses() {
  const [courses, setCourses] = useState<Course[]>([]), [videos, setVideos] = useState<Array<{ id: string; name: string }>>([]), [selected, setSelected] = useState<string[]>([]), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function load() {
    const [mine, channel] = await Promise.all([api<{ items: Course[] }>("/api/courses/mine"), api<{ channel: { id: string } }>("/api/channels/me")]);
    const library = await api<Page<{ id: string; name: string }>>(`/api/videos?channelId=${channel.channel.id}&page=1&limit=100`);
    setCourses(mine.items); setVideos(library.items);
  }
  useEffect(() => { load().catch(cause => setError(notifyError(cause, "Could not load premium course tools."))); }, []);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); const fields = new FormData(event.currentTarget);
    try {
      const result = await api<{ course: Course }>("/api/courses", { method: "POST", body: JSON.stringify({ title: fields.get("title"), description: fields.get("description"), status: fields.get("status"), lessons: selected.map(id => ({ video: id })) }) });
      const thumbnail = fields.get("thumbnail");
      if (thumbnail instanceof File && thumbnail.size) { const image = new FormData(); image.set("thumbnail", thumbnail); await api(`/api/courses/${result.course.id}/thumbnail`, { method: "POST", body: image }); }
      event.currentTarget.reset(); setSelected([]); await load(); notifySuccess("Premium course saved.");
    } catch (cause) { setError(notifyError(cause, "Could not save premium course.")); } finally { setBusy(false); }
  }
  async function toggle(course: Course) {
    setBusy(true); try { await api(`/api/courses/${course.id}`, { method: "PATCH", body: JSON.stringify({ title: course.title, description: course.description, lessons: course.lessons.map(item => ({ video: item.video.id, title: item.title })), status: course.status === "published" ? "draft" : "published" }) }); await load(); }
    catch (cause) { setError(notifyError(cause, "Could not update premium course.")); } finally { setBusy(false); }
  }
  return <section className="course-manager"><header><span>Creator Studio</span><h1>Premium Courses</h1><p>Group your ready videos into an ordered premium course for paid members.</p></header>
    <form onSubmit={create}><fieldset disabled={busy}><label className="account-field">Premium course title<input name="title" required maxLength={120} /></label><label className="account-field">Description<textarea name="description" rows={3} maxLength={3000} /></label><label className="account-field">Premium course thumbnail<input name="thumbnail" type="file" accept="image/jpeg,image/png,image/webp" /></label><fieldset className="lesson-picker"><legend>Lessons in order</legend>{videos.filter(video => !selected.includes(video.id)).map(video => <button type="button" key={video.id} onClick={() => setSelected(current => [...current, video.id])}>+ {video.name}</button>)}<ol>{selected.map((id, index) => { const video = videos.find(item => item.id === id); return <li key={id}><span>{index + 1}. {video?.name}</span><button type="button" onClick={() => setSelected(current => current.filter(item => item !== id))}>Remove</button></li>; })}</ol></fieldset><label className="account-field">Visibility<select name="status" defaultValue="draft"><option value="draft">Draft</option><option value="published">Published</option></select></label><button className="account-action-button" type="submit">Save premium course</button></fieldset></form>
    {error && <p className="account-form-message is-error" role="alert">{error}</p>}<div className="managed-course-list">{courses.map(course => <article key={course.id}><div><span>{course.status}</span><h2>{course.title}</h2><p>{course.lessons.length} lessons</p></div><button disabled={busy} onClick={() => void toggle(course)}>{course.status === "published" ? "Move to draft" : "Publish"}</button></article>)}</div>
  </section>;
}
