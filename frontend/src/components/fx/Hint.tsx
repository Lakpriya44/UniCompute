"use client";

import { Tooltip } from "radix-ui";
import styles from "./fx.module.css";

/** Small accessible tooltip (Radix Tooltip). The trigger must be a focusable element. */
export default function Hint({ text, children }: { text: string; children: React.ReactElement }) {
  return <Tooltip.Root>
    <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
    <Tooltip.Portal><Tooltip.Content className={styles.tooltip} sideOffset={6}>{text}<Tooltip.Arrow className={styles.tooltipArrow} /></Tooltip.Content></Tooltip.Portal>
  </Tooltip.Root>;
}
