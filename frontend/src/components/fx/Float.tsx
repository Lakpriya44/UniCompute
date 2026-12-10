"use client";

import * as m from "motion/react-m";

/** Gentle floating motion for a hero illustration. Disabled automatically under reduced motion. */
export default function Float({ children, className }: { children: React.ReactNode; className?: string }) {
  return <m.div className={className} initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: [0, -10, 0] }} transition={{ opacity: { duration: 0.8, delay: 0.3 }, y: { duration: 6, repeat: Infinity, ease: "easeInOut", delay: 1.1 } }}>{children}</m.div>;
}
