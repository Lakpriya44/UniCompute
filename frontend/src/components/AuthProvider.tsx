"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { currentUser } from "@/app/login/actions";
import type { AuthUser } from "@/lib/auth";
import { Loading } from "./ui";

const AuthContext = createContext<AuthUser | null>(null);
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    const check = async () => {
      const result = await currentUser().catch(() => ({ user: null, unavailable: true }));
      if (!active) return;
      setUser(result.user);
      setError(result.unavailable);
      if (!result.user && !result.unavailable) window.location.replace(`/session?next=${encodeURIComponent(path)}`);
      else if (result.user && path.startsWith("/admin") && result.user.role !== "ADMIN") window.location.replace("/dashboard");
    };
    void check();
    const onVisibility = () => { if (document.visibilityState === "visible") void check(); };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(check, 60000);
    return () => { active = false; window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", onVisibility); window.clearInterval(timer); };
  }, [path]);
  const ready = !!user && !error && (!path.startsWith("/admin") || user.role === "ADMIN");
  // Proxy already verifies every protected document request. Keep the route
  // segment mounted for Next's navigation validation; hide UI until revalidated.
  return <AuthContext.Provider value={user}>
    {error && <main className="dashboard-main"><p role="alert">The account service is unavailable. Your workspace is hidden until your session can be verified.</p><button className="button" onClick={() => window.location.reload()}>Try again</button></main>}
    {!ready && !error && <Loading />}
    <div hidden={!ready}>{children}</div>
  </AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);
