"use client";

import { Slider } from "radix-ui";
import styles from "./fx.module.css";

/** Draggable companion to a number input (Radix Slider). The number input stays the source of truth. */
export default function ResourceSlider({ value, min, max, label, onChange }: { value: string; min: number; max: number; label: string; onChange: (value: string) => void }) {
  const n = Number(value);
  const current = Number.isFinite(n) && value !== "" ? Math.min(max, Math.max(min, n)) : min;
  return <Slider.Root className={styles.slider} min={min} max={max} step={1} value={[current]} onValueChange={([v]) => onChange(String(v))} aria-label={label}>
    <Slider.Track className={styles.sliderTrack}><Slider.Range className={styles.sliderRange} /></Slider.Track>
    <Slider.Thumb className={styles.sliderThumb} aria-label={label} />
  </Slider.Root>;
}
