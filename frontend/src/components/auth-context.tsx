"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, signIn, type Theme, type User } from "@/lib/api";
import { guestUsageForImport, markGuestUsageImported } from "@/lib/guest-usage";

type AuthValue = {
  user: User | null;
  loading: boolean;
  signIn: () => void;
  signOut: () => Promise<void>;
  updateUsername: (username: string) => Promise<void>;
  updateLanguage: (language: string) => Promise<void>;
  updateTheme: (theme: Theme) => Promise<void>;
  refreshUser: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const userId = user?.id;
  const pendingTheme = useRef<Theme | null>(null);

  useEffect(() => {
    if (!user?.theme) return;
    document.documentElement.dataset.theme = user.theme;
    window.localStorage.setItem("theme", user.theme);
  }, [user?.theme]);

  useEffect(() => {
    let active = true;
    api<{ user: User }>("/auth/me")
      .then(async ({ user }) => {
        if (active) setUser(user);
        const guest = guestUsageForImport(user.id);
        if (guest) {
          await api("/api/me/usage/import", { method: "POST", body: JSON.stringify({ watchSeconds: guest.watchSeconds, premiumVideoIds: guest.premiumVideoIds }) }).then(() => markGuestUsageImported(guest.marker)).catch(() => undefined);
        }
      })
      .catch(() => { if (active) setUser(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const synchronize = () => {
      if (document.visibilityState === "hidden") return;
      api<{ user: User }>("/auth/me").then(result => { if (active) setUser(current => pendingTheme.current && current ? { ...result.user, theme: pendingTheme.current } : result.user); }).catch(() => undefined);
    };
    const timer = window.setInterval(synchronize, 60_000);
    window.addEventListener("focus", synchronize);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", synchronize); };
  }, [userId]);

  async function refreshUser() {
    const result = await api<{ user: User }>("/auth/me");
    setUser(result.user);
  }

  async function signOut() {
    await api<void>("/auth/logout", { method: "POST" });
    setUser(null);
    window.localStorage.removeItem("theme");
    delete document.documentElement.dataset.theme;
    router.replace("/");
  }

  async function updateUsername(username: string) {
    const result = await api<{ user: User }>("/auth/username", { method: "PATCH", body: JSON.stringify({ username }) });
    setUser(result.user);
  }

  async function updateLanguage(language: string) {
    const result = await api<{ user: User }>("/auth/language", { method: "PATCH", body: JSON.stringify({ language }) });
    setUser(result.user);
  }

  async function updateTheme(theme: Theme) {
    const previous = user?.theme;
    pendingTheme.current = theme;
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem("theme", theme);
    setUser(current => current ? { ...current, theme } : current);
    try {
      const result = await api<{ user: User }>("/auth/theme", { method: "PATCH", body: JSON.stringify({ theme }) });
      pendingTheme.current = null;
      setUser(result.user);
    } catch (error) {
      pendingTheme.current = null;
      if (previous) { document.documentElement.dataset.theme = previous; window.localStorage.setItem("theme", previous); setUser(current => current ? { ...current, theme: previous } : current); }
      throw error;
    }
  }

  return <AuthContext.Provider value={{ user, loading, signIn, signOut, updateUsername, updateLanguage, updateTheme, refreshUser }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth requires AuthProvider");
  return value;
}
