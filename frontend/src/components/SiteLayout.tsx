"use client";

import { usePathname } from "next/navigation";
import AppShell from "./AppShell";
import { HPCProvider } from "./HPCProvider";
import { AuthProvider } from "./AuthProvider";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (["/", "/landing", "/login", "/register", "/session"].includes(pathname)) return children;
  // The admin route tree supplies its own layout, navigation, and provider.
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return <AuthProvider>{children}</AuthProvider>;
  return <AuthProvider><HPCProvider><AppShell>{children}</AppShell></HPCProvider></AuthProvider>;
}
