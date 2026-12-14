"use client";

import * as m from "motion/react-m";

/** Fades and lifts its content into view once, when scrolled to (React Bits "Fade Content" style). */
export default function Reveal({ children, delay = 0, y = 18, className }: { children: React.ReactNode; delay?: number; y?: number; className?: string }) {
  return <m.div className={className} initial={{ opacity: 0, y }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "0px 0px -60px 0px" }} transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1], delay }}>{children}</m.div>;
}
