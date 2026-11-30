"use client";

import { createContext, useContext, useEffect, useState } from "react";

type NavigationContextValue = {
  sidebarOpen: boolean;
  toggleSidebar: () => void;
  closeSidebar: () => void;
};

const NavigationContext = createContext<NavigationContextValue | null>(null);

export function NavigationProvider({ children }: { children: React.ReactNode }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 900px)");
    const syncViewport = () => setSidebarOpen(!mobile.matches);
    syncViewport();
    mobile.addEventListener("change", syncViewport);
    return () => mobile.removeEventListener("change", syncViewport);
  }, []);

  return (
    <NavigationContext.Provider value={{
      sidebarOpen,
      toggleSidebar: () => setSidebarOpen((open) => !open),
      closeSidebar: () => setSidebarOpen(false),
    }}>
      {children}
    </NavigationContext.Provider>
  );
}

export function useNavigation() {
  const context = useContext(NavigationContext);
  if (!context) throw new Error("useNavigation must be used inside NavigationProvider");
  return context;
}
