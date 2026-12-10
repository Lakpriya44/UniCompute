"use client";

import { Accordion } from "radix-ui";
import { ChevronDown } from "lucide-react";
import styles from "./fx.module.css";

/** Animated, keyboard-accessible FAQ (Radix Accordion). */
export default function FaqAccordion({ items, tone = "light" }: { items: (readonly [string, string])[]; tone?: "light" | "dark" }) {
  return <Accordion.Root type="single" collapsible className={styles.accordion} data-tone={tone}>
    {items.map(([q, a]) => <Accordion.Item key={q} value={q} className={styles.accItem}>
      <Accordion.Header className={styles.accHeader}><Accordion.Trigger className={styles.accTrigger}>{q}<ChevronDown size={16} aria-hidden="true" /></Accordion.Trigger></Accordion.Header>
      <Accordion.Content className={styles.accContent}><p>{a}</p></Accordion.Content>
    </Accordion.Item>)}
  </Accordion.Root>;
}
