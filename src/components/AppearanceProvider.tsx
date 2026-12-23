import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ThemeProvider } from "next-themes";
import { APPEARANCE_KEY, AppearanceContext, getTimeTheme, readAppearance, type Appearance } from "@/lib/appearance";

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [appearance, setPreference] = useState(readAppearance);
  const [scheduledTheme, setScheduledTheme] = useState(getTimeTheme);

  const setAppearance = useCallback((value: Appearance) => {
    setScheduledTheme(getTimeTheme());
    setPreference(value);
    try { localStorage.setItem(APPEARANCE_KEY, value); } catch { /* Keep the choice for this session. */ }
  }, []);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === APPEARANCE_KEY || event.key === null) setPreference(readAppearance());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  useEffect(() => {
    if (appearance !== "auto") return;
    let timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      const now = new Date();
      setScheduledTheme(getTimeTheme(now));
      const boundary = new Date(now);
      boundary.setHours(now.getHours() < 6 ? 6 : now.getHours() < 18 ? 18 : 30, 0, 0, 0);
      // Recheck the clock after wake, time-zone changes, and at the exact boundary.
      timer = window.setTimeout(refresh, Math.min(60_000, boundary.getTime() - now.getTime()));
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [appearance]);

  const value = useMemo(() => ({ appearance, setAppearance }), [appearance, setAppearance]);
  return (
    <AppearanceContext.Provider value={value}>
      <ThemeProvider attribute="class" enableSystem={false} defaultTheme="light"
        forcedTheme={appearance === "auto" ? scheduledTheme : appearance} disableTransitionOnChange>
        {children}
      </ThemeProvider>
    </AppearanceContext.Provider>
  );
}
