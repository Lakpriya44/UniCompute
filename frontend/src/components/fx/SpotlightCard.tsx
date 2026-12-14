"use client";

import { useRef } from "react";
import styles from "./fx.module.css";

/** Card with a soft light that follows the pointer (React Bits "Spotlight Card" style). Mouse and pen only. */
export default function SpotlightCard({ children, className = "", color = "rgba(66, 191, 255, .18)" }: { children: React.ReactNode; className?: string; color?: string }) {
  const ref = useRef<HTMLElement>(null);
  function move(event: React.PointerEvent<HTMLElement>) {
    if (event.pointerType === "touch" || !ref.current) return;
    const box = ref.current.getBoundingClientRect();
    ref.current.style.setProperty("--spot-x", `${event.clientX - box.left}px`);
    ref.current.style.setProperty("--spot-y", `${event.clientY - box.top}px`);
  }
  return <article ref={ref} onPointerMove={move} className={`${styles.spotlight} ${className}`} style={{ "--spot-color": color } as React.CSSProperties}>{children}</article>;
}
