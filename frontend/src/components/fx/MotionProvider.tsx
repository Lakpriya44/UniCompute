"use client";

import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { Tooltip } from "radix-ui";

/** App-wide animation settings: small Motion bundle, honours the OS "reduce motion" setting. */
export default function MotionProvider({ children }: { children: React.ReactNode }) {
  return <LazyMotion features={domAnimation} strict><MotionConfig reducedMotion="user"><Tooltip.Provider delayDuration={200}>{children}</Tooltip.Provider></MotionConfig></LazyMotion>;
}
