"use client";

import { useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { Panel } from "./ui";
import { apiHpcService } from "@/services/api-hpc-service";
import type { JobResults as Results } from "@/types/hpc";

/**
 * Log and result references for one job, from GET /jobs/:id/results.
 * Shows where the scheduler writes the job's output; file contents are not fetched.
 * Reloads when the job's status changes (e.g. Pending -> Running makes the paths available).
 */
export default function JobResults({ jobId, status }: { jobId: string; status: string }) {
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    apiHpcService.getJobResults(jobId)
      .then(next => { if (live) { setResults(next); setError(null); } })
      .catch(e => { if (live) setError(e instanceof Error ? e.message : "Unable to load logs and results."); });
    return () => { live = false; };
  }, [jobId, status]);

  return <Panel title="Logs and results" description="Where this job's output is written on the cluster" action={<FileText size={18} />}><div className="panel-body">
    {error ? <p className="field-error" role="alert">{error}</p>
      : !results ? <p className="muted">Loading…</p>
      : !results.available ? <p className="muted">{results.message ?? "No logs or results are available for this job."}</p>
      : <dl className="detail-list">{results.references.map(ref => <div key={ref.kind}><dt>{ref.label}</dt><dd className="break-word"><code>{ref.location}</code></dd></div>)}</dl>}
  </div></Panel>;
}
