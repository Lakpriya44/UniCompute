/**
 * Scheduler port (UNICOM-24).
 *
 * Job Management talks to the scheduler only through this interface, so the
 * mock simulator and the real Slurm adapter can be swapped with SCHEDULER_MODE
 * without touching domain rules (credits, ownership, validation).
 *
 * Implementations:
 *   - MockSchedulerAdapter  (SCHEDULER_MODE=mock, default) - in-process simulator
 *   - SlurmSshAdapter       (SCHEDULER_MODE=slurm)          - sbatch/squeue/sacct over SSH
 */

/** Injection token for the active scheduler implementation. */
export const SCHEDULER_PORT = Symbol('SCHEDULER_PORT');

/** Platform job states. Matches the Prisma `JobStatus` enum and the frontend `JOB_STATUSES`. */
export type SchedulerJobStatus = 'Pending' | 'Running' | 'Completed' | 'Failed' | 'Cancelled';

/** What Job Management hands to the scheduler after validation and the credit check. */
export interface SchedulerJobSubmission {
  /** Platform job ID (UUID). Stored on the scheduler side so jobs can be traced back. */
  jobId: string;
  name: string;
  workload: string;
  cpu: number;
  gpu: number;
  ramGb: number;
  runtimeMinutes: number;
  /** Mock only: finish the job as Failed at half its run time. Ignored by real Slurm. */
  simulateFailure?: boolean;
}

/** Scheduler-side view of one job. */
export interface SchedulerJobInfo {
  schedulerJobId: string;
  /** Platform job ID if the scheduler knows it (empty string when it does not, e.g. from sacct). */
  platformJobId: string;
  status: SchedulerJobStatus;
  submittedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  /** 0-100 */
  progress: number;
  failureReason: string | null;
  /**
   * Share of the estimated credits to charge, 0..1.
   * Only meaningful once the job is in a terminal state; active jobs report 0.
   */
  chargedFraction: number;
}

export interface ResourceCapacity {
  available: number;
  total: number;
}

export interface ClusterResourceAvailability {
  cpu: ResourceCapacity;
  gpu: ResourceCapacity;
  ramGb: ResourceCapacity;
  cluster: 'Operational' | 'Degraded' | 'Unavailable';
  scheduler: 'Mock Slurm' | 'Slurm';
  runningJobs: number;
  queuedJobs: number;
}

/** Where a job's output can be found. References only: file contents are not fetched or proxied. */
export interface JobResultReference {
  kind: 'stdout' | 'stderr';
  label: string;
  /** Path on the cluster's shared filesystem. */
  location: string;
}

/** Output and log references the active scheduler can offer for one job. */
export interface JobResultReferences {
  /** False when this execution mode produces no real output (mock) or output paths are not configured. */
  available: boolean;
  /** Why references are not available, in plain language; null when they are. */
  message: string | null;
  references: JobResultReference[];
}

export interface SchedulerPort {
  /** Queue a job. Resolves with the scheduler's job ID and initial state (normally Pending). */
  submit(submission: SchedulerJobSubmission): Promise<SchedulerJobInfo>;

  /** Current state of a job, or null if the scheduler no longer knows it. */
  getStatus(schedulerJobId: string): Promise<SchedulerJobInfo | null>;

  /**
   * Cancel a Pending or Running job.
   * Rejects if the job is unknown or already in a terminal state.
   */
  cancel(schedulerJobId: string): Promise<SchedulerJobInfo>;

  /**
   * Log and result references for a job. `started` is whether the job ever began running
   * (a job cancelled while Pending never wrote output).
   * Adapters return available=false (with a reason) when they have nothing real to offer.
   */
  getResultReferences(schedulerJobId: string, started: boolean): JobResultReferences;

  /** Cluster capacity and queue counts for the resources dashboard. */
  getAvailability(): Promise<ClusterResourceAvailability>;

  /**
   * Move a simulated clock forward. Used by the mock and its tests;
   * real schedulers keep their own clock and implement this as a no-op.
   */
  advanceSimulation(now?: Date): void;
}
