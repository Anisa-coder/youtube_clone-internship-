import type { Metadata } from "next";
import "./globals.css";
import SiteChrome from "@/components/site-chrome";
import { NavigationProvider } from "@/components/navigation-context";
import { AuthProvider } from "@/components/auth-context";
import { Toaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: "YouTube — Discover videos",
  description: "Browse uploaded videos and manage your channel.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try{const theme=localStorage.getItem("theme");if(theme==="light"||theme==="dark")document.documentElement.dataset.theme=theme}catch{}` }} />
      </head>
      <body>
        <NavigationProvider>
          <AuthProvider>
            <SiteChrome>{children}</SiteChrome>
            <Toaster />
          </AuthProvider>
        </NavigationProvider>
      </body>
    </html>
  );
}
