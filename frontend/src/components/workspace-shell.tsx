"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ArrowLeft, BookOpen, FileClock, LayoutDashboard, Menu, ReceiptText, ShieldCheck, Upload, Video } from "lucide-react";
import { useAuth } from "@/components/auth-context";
import ChannelAvatar from "@/components/channel-avatar";
import MeetingsMenu from "@/components/meetings-menu";
import styles from "./workspace-shell.module.css";

const adminLinks = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/moderation", label: "Moderation", icon: ShieldCheck },
  { href: "/admin/download-logs", label: "Download logs", icon: FileClock },
  { href: "/admin/subscription-logs", label: "Subscription logs", icon: ReceiptText },
  { href: "/admin/content", label: "Content & ads", icon: Video },
];

export default function WorkspaceShell({ area, children }: { area: "studio" | "admin"; children: React.ReactNode }) {
  const { user, loading, signIn } = useAuth();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const admin = area === "admin";
  const allowed = user && (!admin || user.isAdmin);
  const label = admin ? "Admin" : "Creator Studio";

  return <div className={`${styles.shell} ${admin ? styles.admin : styles.studio}`}>
    <header className={styles.header}>
      <div className={styles.brandArea}>
        {admin && allowed && <button className={styles.menu} type="button" aria-label="Toggle admin navigation" aria-controls="admin-navigation" aria-expanded={open} onClick={() => setOpen(!open)}><Menu size={22} /></button>}
        <Link className={styles.brand} href={admin ? "/admin" : "/studio"} aria-label={`YouTube ${label}`}>
          <Image src="/youtube.svg" width={31} height={22} alt="" />
          <span>{label}</span>
        </Link>
      </div>
      <nav className={styles.headerLinks} aria-label={`${label} shortcuts`}>
        <MeetingsMenu />
        {!admin && allowed && <Link href="/studio#upload" aria-label="Upload video"><Upload size={17} aria-hidden="true" /><span>Upload video</span></Link>}
        {!admin && allowed && <Link href="/studio/courses" aria-label="Manage premium courses"><BookOpen size={17} aria-hidden="true" /><span>Premium Courses</span></Link>}
        <Link href="/" aria-label="Back to YouTube"><ArrowLeft size={17} aria-hidden="true" /><span>Back to YouTube</span></Link>
        {user && <Link href="/profile" className={styles.profile} aria-label="Your profile">
          <ChannelAvatar name={user.name} picture={user.picture} />
        </Link>}
      </nav>
    </header>
    {loading ? <main className={styles.gate}><p role="status">Checking your account…</p></main>
      : !user ? <main className={styles.gate}><h1>{label}</h1><p>Sign in to open {admin ? "the admin area" : "your creator studio"}.</p><button type="button" className="account-action-button" onClick={signIn}>Sign in</button></main>
      : !allowed ? <main className={styles.gate}><h1>Admin access required</h1><p role="alert">This account does not have administrator access.</p><Link href="/">Return to YouTube</Link></main>
      : <>
        {admin && <>
          <aside id="admin-navigation" className={`${styles.sidebar} ${open ? styles.open : ""}`}>
            <p>ADMINISTRATION</p>
            <nav aria-label="Admin navigation">
              {adminLinks.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} onClick={() => setOpen(false)}>
                <Icon size={19} aria-hidden="true" />{label}
              </Link>)}
            </nav>
          </aside>
          {open && <button type="button" className={styles.scrim} aria-label="Close admin navigation" onClick={() => setOpen(false)} />}
        </>}
        <main className={styles.main}>{children}</main>
      </>}
  </div>;
}
