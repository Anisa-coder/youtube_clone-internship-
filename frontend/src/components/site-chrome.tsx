"use client";

import { usePathname } from "next/navigation";
import Navbar from "@/components/navbar";
import Sidebar from "@/components/sidebar";

export default function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const workspace = ["/studio", "/admin", "/moderation", "/channel/create"].some(path => pathname === path || pathname.startsWith(path + "/"));
  return <>
    {!workspace && <><Navbar /><Sidebar /></>}
    {children}
  </>;
}
