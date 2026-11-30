"use client";

import type { ElementType } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Clock3,
  BookOpen,
  Home,
  UserRound,
} from "lucide-react";
import { useNavigation } from "@/components/navigation-context";

type SideItem = { label: string; icon: ElementType; href?: string };

const primaryLinks: SideItem[] = [
  { label: "Home", icon: Home, href: "/" },
  { label: "Premium Courses", icon: BookOpen, href: "/courses" },
];

const youLinks: SideItem[] = [
  { label: "Watch later", icon: Clock3, href: "/watch-later" },
  { label: "Your channel", icon: UserRound, href: "/channel" },
];

function FilledIcon({ label }: { label: string }) {
  if (label === "Watch later") return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="currentColor" />
    <path d="M12 6v6h4" stroke="var(--hover)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
  if (label === "Your channel") return <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="12" cy="7" r="4" />
    <path d="M3 20a9 9 0 0 1 18 0v1H3z" />
  </svg>;
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2 2 10.3V20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-9.7L12 2Z" />
    <path d="M9.5 22v-7a2.5 2.5 0 0 1 5 0v7" fill="var(--hover)" />
  </svg>;
}

function SidebarLink({ item }: { item: SideItem }) {
  const Icon = item.icon;
  const pathname = usePathname();
  const { closeSidebar } = useNavigation();
  const active = item.href === pathname;
  return (
    <Link className={`side-link ${active ? "active" : ""}`} href={item.href ?? "/"} aria-current={active ? "page" : undefined} onClick={() => { if (window.matchMedia("(max-width: 900px)").matches) closeSidebar(); }}>
      {active ? <FilledIcon label={item.label} /> : <Icon size={21} />}
      <span>{item.label}</span>
    </Link>
  );
}

export default function Sidebar() {
  const { sidebarOpen, closeSidebar } = useNavigation();

  return (
    <>
      <aside className={`sidebar ${sidebarOpen ? "" : "collapsed"}`}>
        <nav>
          <section>{primaryLinks.map((item) => <SidebarLink key={item.label} item={item} />)}</section>
          <div>{youLinks.map((item) => <SidebarLink key={item.label} item={item} />)}</div>
        </nav>
      </aside>
      {sidebarOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={closeSidebar} />}
    </>
  );
}
