import type { Metadata } from "next";
import SubscriptionPlans from "@/components/subscription-plans";

export const metadata: Metadata = { title: "Subscription — YouTube" };
export default function SubscriptionPage() { return <main className="content profile-page"><SubscriptionPlans /></main>; }
