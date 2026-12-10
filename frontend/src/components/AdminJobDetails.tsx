"use client";

import Link from "next/link";
import { ArrowLeft, Info } from "lucide-react";
import { useHPC } from "./HPCProvider";
import { EmptyState, Loading, PageHeading, Panel, StatusBadge } from "./ui";
import { credits, dateTime, runtime } from "@/lib/format";
import { isActive } from "@/lib/scheduler";

export default function AdminJobDetails({ id }: { id: string }) {
  const { data } = useHPC();
  if (!data) return <Loading />;
  const job = data.jobs.find(item => item.id === id);
  if (!job) return <EmptyState title="Job not found" description="This job may have been deleted or may belong to a different local workspace." href="/admin#admin-jobs" action="Back to job management" />;

  return <>
    <Link href="/admin#admin-jobs" className="text-link back-link"><ArrowLeft size={14} /> Back to job management</Link>
    <PageHeading title={job.name} description={job.id}><StatusBadge status={job.status} /></PageHeading>
    <div className="notice"><Info size={18} />This is a simulated workload in the local admin preview.</div>
    <div className="split-layout">
      <div className="stack">
        <Panel title="Job overview" description="Requested configuration">
          <div className="panel-body"><dl className="detail-list">
            {[["Researcher", data.user.name], ["Workload", job.workload], ["CPU cores", job.cpu], ["GPUs", job.gpu], ["Memory", `${job.ramGb} GB`], ["Requested wall time", runtime(job.runtimeMinutes)], ["Submitted · SLST", dateTime(job.submittedAt)], ["Finished · SLST", job.finishedAt ? dateTime(job.finishedAt) : "Not finished"]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>{job.description && <><hr className="rule" /><p className="muted break-word">{job.description}</p></>}</div>
        </Panel>
        <Panel title="Execution progress" description="Mock scheduler status">
          <div className="panel-body"><div className="cluster-row"><span>{job.status}</span><strong>{job.progress}%</strong></div>
            <div className="progress-track" role="progressbar" aria-label="Mock job progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={job.progress}><span style={{ width: `${job.progress}%` }} /></div>
            <p className="muted">{job.startedAt ? `Started ${dateTime(job.startedAt)} SLST` : "Execution has not started."}</p>
          </div>
        </Panel>
      </div>
      <div className="stack">
        <Panel title="Credit accounting"><div className="panel-body">
          <div className="cluster-row"><span>Estimated</span><strong>{credits(job.estimatedCredits)} cr</strong></div>
          <div className="cluster-row"><span>Reserved</span><strong>{credits(isActive(job) ? job.estimatedCredits : 0)} cr</strong></div>
          <div className="cluster-row"><span>Consumed</span><strong>{credits(job.chargedCredits)} cr</strong></div>
        </div></Panel>
        <Panel title="Job management"><div className="panel-body article"><p>Delete jobs or restore deleted history from the admin job monitor. Consumed credits remain recorded.</p><Link href="/admin#admin-jobs" className="button">Manage jobs</Link></div></Panel>
      </div>
    </div>
  </>;
}
