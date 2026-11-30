import type { Metadata } from "next";
import OtpVerification from "@/components/otp-verification";

export const metadata: Metadata = { title: "Verify login — YouTube" };

export default function VerifyLoginPage() {
  return <main className="content auth-verification-page"><OtpVerification /></main>;
}
