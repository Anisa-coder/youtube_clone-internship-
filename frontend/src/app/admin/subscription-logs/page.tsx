import type { Metadata } from "next";
import SubscriptionLogs from "@/components/subscription-logs";

export const metadata: Metadata = { title: "Subscription logs — Admin" };
export default function AdminSubscriptionLogsPage() {
  return <SubscriptionLogs />;
}
