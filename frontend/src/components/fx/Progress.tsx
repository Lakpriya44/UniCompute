"use client";

import { Progress as RadixProgress } from "radix-ui";
import styles from "./fx.module.css";

/** Accessible animated progress bar (Radix Progress), styled with CSS Modules. */
export default function Progress({ value, max = 100, label, tone = "blue" }: { value: number; max?: number; label: string; tone?: "blue" | "cyan" | "violet" | "green" }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return <RadixProgress.Root className={styles.progress} value={value} max={max} aria-label={label} data-tone={tone}>
    <RadixProgress.Indicator className={styles.progressBar} style={{ transform: `translateX(-${100 - pct}%)` }} />
  </RadixProgress.Root>;
}
