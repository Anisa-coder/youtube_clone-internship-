import type { Metadata } from "next";
import DownloadLogs from "@/components/download-logs";

export const metadata: Metadata = { title: "Download logs — Admin" };
export default function AdminDownloadLogsPage() {
  return <DownloadLogs />;
}
