"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  ["Profile", "/profile"],
  ["Downloads", "/profile/downloads"],
  ["Subscription", "/profile/subscription"],
  ["Security", "/profile/security"],
] as const;

export default function ProfileNav() {
  const pathname = usePathname();
  return <nav className="profile-nav" aria-label="Profile sections">
    {links.map(([label, href]) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}>{label}</Link>)}
  </nav>;
}
