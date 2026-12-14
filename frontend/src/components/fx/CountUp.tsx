"use client";

import { useEffect, useRef } from "react";
import { animate, useInView, useReducedMotion } from "motion/react";

/** Counts from the previous value to `to` when visible (React Bits "Count Up" style). */
export default function CountUp({ to, decimals = 0, duration = 1.4, className = "" }: { to: number; decimals?: number; duration?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const from = useRef(0);
  const inView = useInView(ref, { once: true, margin: "0px 0px -40px 0px" });
  const reduce = useReducedMotion();
  const format = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  useEffect(() => {
    const el = ref.current;
    if (!el || !inView || !Number.isFinite(to)) return;
    if (reduce) { el.textContent = format(to); from.current = to; return; }
    const controls = animate(from.current, to, { duration, ease: [0.16, 1, 0.3, 1], onUpdate: v => { el.textContent = format(v); } });
    from.current = to;
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, inView, reduce, decimals, duration]);
  return <span ref={ref} className={className}>{format(to)}</span>;
}
