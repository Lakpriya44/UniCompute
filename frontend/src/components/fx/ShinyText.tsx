import styles from "./fx.module.css";

/** Light sweep across text (React Bits "Shiny Text" style). Pure CSS; stops under reduced motion. */
export default function ShinyText({ children }: { children: React.ReactNode }) {
  return <span className={styles.shiny}>{children}</span>;
}
