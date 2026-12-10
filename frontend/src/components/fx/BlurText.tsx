"use client";

import * as m from "motion/react-m";
import styles from "./fx.module.css";

/**
 * Word-by-word blur-in heading text (React Bits "Blur Text" style, built with Motion).
 * Words are split, never letters, so lines only wrap between words.
 */
export default function BlurText({ text, delay = 0, step = 0.08, className = "" }: { text: string; delay?: number; step?: number; className?: string }) {
  const words = text.split(" ");
  return <span className={`${styles.blurText} ${className}`} aria-label={text} role="text">
    {words.map((word, i) => <span key={`${word}-${i}`} aria-hidden="true">
      <m.span className={styles.word} initial={{ opacity: 0, y: 14, filter: "blur(10px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1], delay: delay + i * step }}>{word}</m.span>{i < words.length - 1 ? " " : ""}
    </span>)}
  </span>;
}
