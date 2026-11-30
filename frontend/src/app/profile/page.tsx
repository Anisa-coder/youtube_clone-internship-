import type { Metadata } from "next";
import ProfileOverview from "@/components/profile-overview";

export const metadata: Metadata = { title: "Your profile — YouTube" };
export default function ProfilePage() { return <main className="content profile-page"><ProfileOverview /></main>; }
