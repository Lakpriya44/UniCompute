"use client";

import { usePathname } from "next/navigation";
import * as m from "motion/react-m";

/** Soft fade-up whenever the workspace route changes. */
export default function PageTransition({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return <m.div key={path} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}>{children}</m.div>;
}
