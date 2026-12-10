"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Activity, AlertCircle, ArrowLeft, ArrowUpRight, CheckCircle2, Cpu, ListTodo, Search, Server, ShieldCheck, Trash2, Users, Wallet } from "lucide-react";
import { useHPC } from "./HPCProvider";
import { EmptyState, Loading, PageHeading, Panel, StatusBadge } from "./ui";
import { credits, dateTime, shortId } from "@/lib/format";
import { JOB_STATUSES, type HPCJob } from "@/types/hpc";
import { hpcService } from "@/services/mock-hpc-service";
import { LIMITS } from "@/lib/scheduler";
import styles from "@/styles/admin.module.css";

const PAGE_SIZE = 6;

export default function AdminDashboard() {
  const { data, refresh } = useHPC();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("All statuses");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [showDeleted, setShowDeleted] = useState(false);
  const [target, setTarget] = useState<HPCJob | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (target && !dialog.current?.open) dialog.current?.showModal();
    else if (!target && dialog.current?.open) dialog.current.close();
  }, [target]);

  async function deleteJob() {
    if (!target || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      await hpcService.deleteJob(target.id);
      await refresh();
      setFeedback({ text: `${target.name} was deleted. Consumed credits were retained. You can restore its history from Deleted jobs.`, error: false });
      dialog.current?.close();
      setTarget(null);
      searchInput.current?.focus();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Unable to delete this job. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function restoreJob(job: HPCJob) {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      await hpcService.restoreJob(job.id);
      await refresh();
      setFeedback({ text: `${job.name} was restored to the job history. Execution was not restarted.`, error: false });
      searchInput.current?.focus();
    } catch (error) {
      setFeedback({ text: error instanceof Error ? error.message : "Unable to restore this job.", error: true });
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <Loading />;

  const { jobs, resources, user, credits: balance } = data;
  const listedJobs = showDeleted ? data.deletedJobs : jobs;
  const search = query.trim().toLowerCase();
  const filteredJobs = listedJobs
    .filter(job => (status === "All statuses" || job.status === status)
      && `${job.name} ${job.id} ${job.workload}`.toLowerCase().includes(search))
    .sort((a, b) => sort === "newest"
      ? b.submittedAt.localeCompare(a.submittedAt)
      : a.submittedAt.localeCompare(b.submittedAt));
  const pageCount = Math.max(1, Math.ceil(filteredJobs.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * PAGE_SIZE;
  const visibleJobs = filteredJobs.slice(start, start + PAGE_SIZE);
  const hasFilters = query !== "" || status !== "All statuses";
  const counts = JOB_STATUSES.map(value => ({ value, count: listedJobs.filter(job => job.status === value).length }));
  const metrics = [
    { label: "Demo researchers", value: 1, note: "One local workspace", icon: Users, tone: "" },
    { label: "Total jobs", value: jobs.length, note: `${jobs.filter(job => job.status === "Completed").length} completed`, icon: ListTodo, tone: "cyan" },
    { label: "Active jobs", value: resources.runningJobs + resources.queuedJobs, note: `${resources.runningJobs} running · ${resources.queuedJobs} queued`, icon: Activity, tone: "violet" },
    { label: "Credits consumed", value: credits(balance.consumed), note: "Simulated usage · No payments", icon: Wallet, tone: "green" },
  ];
  const capacity = [
    { label: "CPU cores", unit: "cores", ...resources.cpu },
    { label: "GPUs", unit: "GPUs", ...resources.gpu },
    { label: "Memory", unit: "GB", ...resources.ramGb },
  ];
  const ledger = [
    ...data.grants.map(grant => ({ id: grant.id, label: grant.kind, date: grant.createdAt, amount: grant.amount })),
    ...[...jobs, ...data.deletedJobs].filter(job => job.finishedAt).map(job => ({ id: job.id, label: `${job.name}${job.deletedAt ? " · Deleted job" : ""}`, date: job.finishedAt!, amount: -job.chargedCredits })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  function clearFilters() {
    setQuery("");
    setStatus("All statuses");
    setPage(1);
  }

  return <div className={styles.dashboard}>
    <PageHeading title="Admin Dashboard" description="Monitor workloads, resources, and research activity.">
      <Link href="/dashboard" className="button"><ArrowLeft size={14} /> Researcher view</Link>
    </PageHeading>

    <section className={styles.banner} aria-label="Admin preview information">
      <div className={styles.bannerIcon}><ShieldCheck size={25} /></div>
      <div className={styles.bannerCopy}>
        <span className={styles.eyebrow}>SPRINT 1 · ADMIN PREVIEW</span>
        <h2>Your cluster, at a glance.</h2>
        <p>You are signed in as an administrator. Job management here still uses this browser’s simulated workspace; multi-user management is not connected.</p>
      </div>
      <span className={styles.liveBadge}><span className="dot" /> Mock cluster online</span>
    </section>

    <div className={`resource-grid ${styles.metrics}`}>
      {metrics.map(({ label, value, note, icon: Icon, tone }) => <article className="resource-card" key={label}>
        <div className="resource-card-top"><p>{label}</p><span className={`resource-icon ${tone}`}><Icon size={17} /></span></div>
        <div className="resource-value"><strong>{value}</strong></div>
        <div className="resource-card-foot">{note}</div>
      </article>)}
    </div>

    {feedback && <div className={`notice ${feedback.error ? "error" : "success"}`} role={feedback.error ? "alert" : "status"}>
      {feedback.error ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}{feedback.text}
    </div>}

    <dialog ref={dialog} className={styles.deleteDialog} aria-labelledby="delete-job-title" aria-describedby="delete-job-description"
      onCancel={event => { if (busy) event.preventDefault(); else setTarget(null); }} onClose={() => setTarget(null)}>
      <span className={styles.deleteIcon}><Trash2 size={23} /></span>
      <h2 id="delete-job-title">Delete this job?</h2>
      <p className={styles.targetName}>{target?.name}</p>
      <p id="delete-job-description">This removes the job from workspace job lists. If it is still active, it will be stopped and unused reserved credits released. Consumed credits remain in the ledger. You can restore the history entry from Deleted jobs; stopped execution will not restart.</p>
      {actionError && <p className="notice error" role="alert">{actionError}</p>}
      <div className={styles.dialogActions}>
        <button type="button" className="button" autoFocus disabled={busy} onClick={() => setTarget(null)}>Keep job</button>
        <button type="button" className="button danger" disabled={busy} onClick={() => void deleteJob()}><Trash2 size={14} />{busy ? "Deleting…" : "Confirm deletion"}</button>
      </div>
    </dialog>

    <div className={styles.layout}>
      <section id="admin-jobs" className={styles.sectionTarget} tabIndex={-1} aria-label="Job management">
      <Panel title={showDeleted ? "Deleted jobs" : "Job monitor"} description="Local demo jobs · Updated automatically" action={<ListTodo size={18} className="muted" />}>
        <div className={styles.statusSummary} aria-label="Job status totals">
          {counts.map(({ value, count }) => <button key={value} type="button" className={styles.statusFilter}
            aria-pressed={status === value} onClick={() => { setStatus(status === value ? "All statuses" : value); setPage(1); }}>
            <span>{value}</span><strong>{count}</strong>
          </button>)}
        </div>
        <div className={`filter-bar ${styles.filters}`}>
          <div className={`search-box ${styles.search}`}><Search size={15} />
            <label className="sr-only" htmlFor="admin-job-search">Search jobs by name, ID, or workload</label>
            <input ref={searchInput} id="admin-job-search" type="search" className="search-input" placeholder="Search jobs, IDs, workloads…" value={query}
              onChange={event => { setQuery(event.target.value); setPage(1); }} />
          </div>
          <label><span className="sr-only">Filter jobs by status</span>
            <select className="filter-select" value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}>
              <option>All statuses</option>{JOB_STATUSES.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label><span className="sr-only">Sort jobs by submission date</span>
            <select className="filter-select" value={sort} onChange={event => { setSort(event.target.value); setPage(1); }}>
              <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
            </select>
          </label>
          {hasFilters && <button type="button" className="button small" onClick={clearFilters}>Clear filters</button>}
          <label className={`check-field ${styles.deletedToggle}`}><input type="checkbox" checked={showDeleted} onChange={event => { setShowDeleted(event.target.checked); clearFilters(); setFeedback(null); }} /> Deleted jobs ({data.deletedJobs.length})</label>
        </div>
        {visibleJobs.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Admin jobs table">
          <table className={`job-table ${styles.jobsTable}`}>
            <caption className="sr-only">Demo workspace jobs, requested resources, status, and consumed credits</caption>
            <thead><tr><th scope="col">Job / submitted</th><th scope="col">Status</th><th scope="col">Resources</th><th scope="col">Consumed</th><th scope="col">Actions</th></tr></thead>
            <tbody>{visibleJobs.map(job => <tr key={job.id}>
              <td>{job.deletedAt ? <strong className="job-name">{job.name}</strong> : <Link className="job-name" href={`/admin/jobs/${job.id}`}>{job.name}</Link>}
                <span className="subtext mono" title={job.id}>{shortId(job.id)}</span>
                <span className="subtext">{dateTime(job.submittedAt)} SLST</span>
              </td>
              <td><StatusBadge status={job.status} /></td>
              <td>{job.cpu} CPU · {job.gpu} GPU<span className="subtext">{job.ramGb} GB RAM</span></td>
              <td>{credits(job.chargedCredits)} cr</td>
              <td>{job.deletedAt ? <button type="button" className="button small" disabled={busy} onClick={() => void restoreJob(job)} aria-label={`Restore ${job.name}`}>Restore</button> : <div className="inline-actions">
                <Link className="icon-button" href={`/admin/jobs/${job.id}`} aria-label={`View details for ${job.name}`}><ArrowUpRight size={16} /></Link>
                <button type="button" className={`button small danger ${styles.deleteButton}`} disabled={busy} aria-label={`Delete ${job.name}`} onClick={() => { setActionError(null); setFeedback(null); setTarget(job); }}><Trash2 size={13} />Delete</button>
              </div>}</td>
            </tr>)}</tbody>
          </table>
        </div> : <EmptyState title={listedJobs.length ? "No matching jobs" : showDeleted ? "No deleted jobs" : "No jobs yet"}
          description={listedJobs.length ? "Change the search or status filter to see other workloads." : showDeleted ? "Deleted jobs will appear here so their history can be restored." : "Jobs submitted from the researcher workspace will appear here."} />}
        <div className={`panel-footer ${styles.pagination}`}>
          <span role="status">{filteredJobs.length ? `${start + 1}–${Math.min(start + PAGE_SIZE, filteredJobs.length)}` : "0"} of {filteredJobs.length} jobs</span>
          {pageCount > 1 && <nav className="inline-actions" aria-label="Job monitor pages">
            <button type="button" className="button small" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button>
            <span>Page {currentPage} of {pageCount}</span>
            <button type="button" className="button small" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
          </nav>}
          <span>Local demo data</span>
        </div>
      </Panel>
      </section>

      <div className={`stack ${styles.sidePanels}`}>
        <section id="admin-resources" className={styles.sectionTarget} tabIndex={-1} aria-label="Cluster resources">
        <Panel title="Cluster resources" action={<span className="status completed">{resources.cluster}</span>}>
          <div className="panel-body">
            <div className="cluster-summary"><span className="resource-icon cyan"><Server size={21} /></span><div><h3>Research cluster</h3><p>{resources.scheduler} · Simulated capacity</p></div></div>
            {capacity.map(resource => <div className={styles.capacity} key={resource.label}>
              <div><strong>{resource.label}</strong><span>{resource.total - resource.available} / {resource.total} in use</span></div>
              <div className={`progress-track ${styles.capacityTrack}`} role="meter" aria-label={`${resource.label} in use`}
                aria-valuemin={0} aria-valuemax={resource.total} aria-valuenow={resource.total - resource.available}
                aria-valuetext={`${resource.total - resource.available} of ${resource.total} ${resource.unit} in use`}>
                <span style={{ width: `${(resource.total - resource.available) / resource.total * 100}%` }} />
              </div>
              <small>{resource.available} {resource.unit} available</small>
            </div>)}
            <div className="info-note"><Cpu size={14} /> First-in, first-out scheduling. Capacity updates as demo jobs run.</div>
          </div>
          <div className="panel-footer"><details className={styles.disclosure}><summary>View per-job resource limits</summary><dl className={styles.creditList}>
            <div><dt>CPU</dt><dd>{LIMITS.cpu} cores</dd></div><div><dt>GPU</dt><dd>{LIMITS.gpu} GPUs</dd></div><div><dt>RAM</dt><dd>{LIMITS.ramGb} GB</dd></div><div><dt>Wall time</dt><dd>{LIMITS.runtimeMinutes / 60} hours</dd></div>
          </dl></details></div>
        </Panel>
        </section>

        <section id="admin-researcher" className={styles.sectionTarget} tabIndex={-1} aria-label="Researcher and credits">
        <Panel title="Demo researcher" description="The account in this local workspace">
          <div className="panel-body">
            <div className={styles.researcher}><span className="avatar" aria-hidden="true">{user.name.split(" ").map(part => part[0]).slice(0, 2).join("")}</span>
              <div><h3>{user.name}</h3><p>{user.email}</p></div>
            </div>
            <p className={styles.institution}>{user.institution} · {user.role}</p>
            <dl className={styles.creditList}>
              <div><dt>Credits allocated</dt><dd>{credits(balance.granted)}</dd></div>
              <div><dt>Available</dt><dd>{credits(balance.available)}</dd></div>
              <div><dt>Reserved for active jobs</dt><dd>{credits(balance.reserved)}</dd></div>
              <div><dt>Consumed</dt><dd>{credits(balance.consumed)}</dd></div>
            </dl>
          </div>
          <div className="panel-footer"><details className={styles.disclosure}><summary>View credit ledger</summary>
            <div className={styles.ledger} role="region" tabIndex={0} aria-label="Admin credit ledger"><ul>{ledger.map(entry => <li key={entry.id}><div><strong>{entry.label}</strong><small>{dateTime(entry.date)} SLST</small></div><span>{entry.amount > 0 ? "+" : ""}{credits(entry.amount)} cr</span></li>)}</ul></div>
          </details></div>
        </Panel>
        </section>
      </div>
    </div>
  </div>;
}
