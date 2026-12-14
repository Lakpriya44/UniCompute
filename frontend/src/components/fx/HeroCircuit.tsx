import styles from "./fx.module.css";

const traces = [
  "M1600 110H1450L1350 210H1280L1220 270", "M1600 160H1470L1380 250H1320L1260 310", "M1600 490H1450L1350 390H1280L1240 350",
  "M1600 550H1440L1330 440H1260L1200 380", "M1250 0V90L1190 150V250", "M1340 0V100L1270 170V260", "M1130 0V100L1170 140V245",
  "M900 600V490L1020 370H1120", "M1100 600V510L1190 420V380", "M760 500H910L1040 370H1110", "M720 190H910L1040 290H1110",
  "M0 520H180L260 440H420", "M0 80H140L220 160H330",
];
const nodes = [[1250, 90], [1340, 100], [1130, 100], [1450, 490], [910, 500], [1020, 370], [1470, 160], [1100, 510], [180, 520], [140, 80]];

/** Animated background for the landing hero: glowing orbs, a faint grid and signals running along circuit traces. Pure SVG + CSS. */
export default function HeroCircuit() {
  return <div className={styles.circuit} aria-hidden="true">
    <div className={styles.grid} />
    <div className={`${styles.orb} ${styles.orbOne}`} /><div className={`${styles.orb} ${styles.orbTwo}`} />
    <svg viewBox="0 0 1600 600" fill="none" preserveAspectRatio="xMidYMid slice" focusable="false">
      <defs><linearGradient id="uc-signal"><stop stopColor="#1766d8" /><stop offset="1" stopColor="#72e4ff" /></linearGradient></defs>
      <g stroke="#2a7cc4" strokeWidth="1" opacity=".28">{traces.map(d => <path key={d} d={d} />)}</g>
      <g stroke="url(#uc-signal)" strokeWidth="2" strokeLinecap="round">{traces.map((d, i) => <path className={styles.signal} key={d} d={d} pathLength="100" style={{ animationDelay: `${i * -1.3}s`, animationDuration: `${7 + (i % 4) * 1.5}s` }} />)}</g>
      <g fill="#65d6ff">{nodes.map(([cx, cy], i) => <circle className={styles.node} key={`${cx}-${cy}`} cx={cx} cy={cy} r="2.6" style={{ animationDelay: `${-i * 0.7}s` }} />)}</g>
    </svg>
    <div className={styles.beam} /><div className={`${styles.beam} ${styles.beamTwo}`} />
  </div>;
}
