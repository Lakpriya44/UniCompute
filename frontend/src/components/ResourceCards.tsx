import Link from "next/link";
import { Cpu, CircuitBoard, MemoryStick, Wallet, ArrowUpRight } from "lucide-react";
import type { DashboardData } from "@/types/hpc";
import CountUp from "./fx/CountUp";
import Progress from "./fx/Progress";
import Hint from "./fx/Hint";
import Reveal from "./fx/Reveal";

export default function ResourceCards({ data }: { data: DashboardData }) {
  const { resources: r, credits: c } = data;
  const cards = [
    { label: "Available CPU cores", value: r.cpu.available, decimals: 0, total: r.cpu.total, unit: "cores", note: `${r.cpu.total} total cluster cores`, icon: Cpu, tone: "", hint: "CPU cores free right now on the simulated cluster" },
    { label: "Available GPUs", value: r.gpu.available, decimals: 0, total: r.gpu.total, unit: "GPUs", note: `${r.gpu.total} simulated accelerators`, icon: CircuitBoard, tone: "cyan", hint: "GPUs free right now; request 0 for CPU-only jobs" },
    { label: "Available RAM", value: r.ramGb.available, decimals: 0, total: r.ramGb.total, unit: "GB", note: `${r.ramGb.total} GB total memory`, icon: MemoryStick, tone: "violet", hint: "Memory free right now on the simulated cluster" },
    { label: "Credit balance", value: c.available, decimals: 2, total: 0, unit: "credits", note: "Ready to use", icon: Wallet, tone: "green", hint: "Credits you can spend; estimates are reserved when you submit" },
  ];
  return <div className="resource-grid">{cards.map(({ label, value, decimals, total, unit, note, icon: Icon, tone, hint }, i) => <Reveal key={label} delay={i * 0.07} y={12}><article className="resource-card"><div className="resource-card-top"><p>{label}</p><Hint text={hint}><span className={`resource-icon ${tone}`} tabIndex={0} aria-label={hint}><Icon size={17} /></span></Hint></div><div className="resource-value"><strong><CountUp to={value} decimals={decimals} /></strong><span>{unit}</span></div>{total > 0 && <Progress value={value} max={total} label={`${label}: ${value} of ${total}`} tone={tone === "" ? "blue" : tone as "cyan" | "violet"} />}<div className="resource-card-foot"><span className="dot" />{note}{unit === "credits" && <Link href="/credits" className="text-link">Top up <ArrowUpRight size={11} /></Link>}</div></article></Reveal>)}</div>;
}
