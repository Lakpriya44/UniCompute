"use client";

import { Cpu } from "lucide-react";
import * as m from "motion/react-m";
import { useReducedMotion } from "motion/react";
import styles from "@/styles/auth.module.css";

/** An exploded chip illustration assembles once beside the login headline. */
export default function LoginChip() {
  const reduceMotion = useReducedMotion();

  return (
    <div className={styles.loginChip} aria-hidden="true">
      {[0, 1, 2].map(layer => (
        <div key={layer} className={styles.chipLevel}>
          <m.div className={styles.chipPlate}
            initial={reduceMotion ? false : { y: -16, opacity: 0.4 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: reduceMotion ? 0 : 0.75, delay: reduceMotion ? 0 : layer * 0.13, ease: "easeOut" }}>
            {layer === 2 && <Cpu strokeWidth={1.35} />}
          </m.div>
        </div>
      ))}
    </div>
  );
}
