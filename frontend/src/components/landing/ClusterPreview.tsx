"use client";

import { useState } from "react";
import { CircuitBoard, Cpu, MemoryStick } from "lucide-react";
import { CAPACITY } from "@/lib/scheduler";
import styles from "./cluster-preview.module.css";

const resources = [
  { key: "cpu", label: "CPU", unit: "cores", icon: Cpu, detail: "For scientific simulations and general computing." },
  { key: "gpu", label: "GPU", unit: "GPUs", icon: CircuitBoard, detail: "For training models and running parallel calculations." },
  { key: "ramGb", label: "Memory", unit: "GB RAM", icon: MemoryStick, detail: "For holding datasets in memory while a job runs." },
] as const;

export default function ClusterPreview() {
  const [selected, setSelected] = useState<(typeof resources)[number]>(resources[0]);
  const Icon = selected.icon;

  return (
    <section className={styles.preview} aria-labelledby="cluster-title" data-resource={selected.key}>
      <div className={styles.header}>
        <h2 id="cluster-title">Cluster explorer</h2>
        <span>Simulated capacity</span>
      </div>
      <div className={styles.stage} key={selected.key} aria-hidden="true">
        <div className={styles.orbit}><i /></div>
        <div className={styles.orbit}><i /></div>
        <div className={styles.orbit}><i /></div>
        <div className={styles.chip}><Icon size={42} strokeWidth={1.4} /></div>
      </div>
      <div className={styles.readout} aria-live="polite" aria-atomic="true">
        <strong>{CAPACITY[selected.key]} <small>{selected.unit}</small></strong>
        <p>{selected.detail}</p>
      </div>
      <div className={styles.options} role="group" aria-label="Explore a cluster resource">
        {resources.map(resource => (
          <button key={resource.key} type="button" aria-pressed={resource === selected}
            onClick={() => setSelected(resource)}>
            <resource.icon size={16} aria-hidden="true" />{resource.label}
          </button>
        ))}
      </div>
    </section>
  );
}
