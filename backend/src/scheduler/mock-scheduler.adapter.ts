import { Injectable, Logger } from '@nestjs/common';
import {
  ClusterResourceAvailability,
  JobResultReferences,
  SchedulerJobInfo,
  SchedulerJobStatus,
  SchedulerJobSubmission,
  SchedulerPort,
} from './scheduler.port';

const TERMINAL: SchedulerJobStatus[] = ['Completed', 'Failed', 'Cancelled'];

/** Share of the estimate charged by the mock for each end state (real Slurm bills by elapsed time). */
const MOCK_CHARGE = { Completed: 1, Failed: 0.5 } as const;

interface MockJob {
  sub: SchedulerJobSubmission;
  schedulerJobId: string;
  status: SchedulerJobStatus;
  submittedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  progress: number;
  failureReason: string | null;
  chargedFraction: number;
}

const envInt = (name: string, fallback: number) => {
  const n = parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

/**
 * In-process Slurm simulator (SCHEDULER_MODE=mock, the default).
 *
 * Behaves like a small FIFO cluster:
 *   - a job waits SIMULATION_QUEUE_DELAY_MS, then starts when enough CPU/GPU/RAM is free
 *   - it runs for SIMULATION_EXECUTION_MS (half that if simulateFailure is set, then fails)
 *   - Completed is charged 100%, Failed 50%, Cancelled by the share of run time used
 *
 * The simulation clock only moves forward. Every read replays events in time order,
 * so capacity and billing stay correct no matter how rarely it is polled.
 * State is in memory: a backend restart forgets all jobs (Job Management then fails
 * them and releases their credits).
 */
@Injectable()
export class MockSchedulerAdapter implements SchedulerPort {
  private readonly logger = new Logger(MockSchedulerAdapter.name);
  private jobs = new Map<string, MockJob>();
  private clock = Date.now();
  /** Seeded from the wall clock so IDs stay unique across restarts (Job.schedulerJobId is unique in the DB). */
  private nextId = Date.now();

  // Read lazily so tests and .env changes apply without re-creating the adapter.
  private get queueDelayMs() {
    return envInt('SIMULATION_QUEUE_DELAY_MS', 8_000);
  }
  private get executionMs() {
    return Math.max(1, envInt('SIMULATION_EXECUTION_MS', 45_000));
  }
  private get capacity() {
    return {
      cpu: envInt('SIMULATION_CLUSTER_CPU', 128),
      gpu: envInt('SIMULATION_CLUSTER_GPU', 8),
      ramGb: envInt('SIMULATION_CLUSTER_RAM_GB', 512),
    };
  }

  // ---------------------------------------------------------------- SchedulerPort
  async submit(sub: SchedulerJobSubmission): Promise<SchedulerJobInfo> {
    this.advanceSimulation();
    const job: MockJob = {
      sub: { ...sub },
      schedulerJobId: `slurm-${this.nextId++}`,
      status: 'Pending',
      submittedAt: this.clock,
      startedAt: null,
      finishedAt: null,
      progress: 0,
      failureReason: null,
      chargedFraction: 0,
    };
    this.jobs.set(job.schedulerJobId, job);
    this.logger.log(`Queued ${job.schedulerJobId} for platform job ${sub.jobId}`);
    return this.toInfo(job);
  }

  async getStatus(schedulerJobId: string): Promise<SchedulerJobInfo | null> {
    this.advanceSimulation();
    const job = this.jobs.get(schedulerJobId);
    return job ? this.toInfo(job) : null;
  }

  async cancel(schedulerJobId: string): Promise<SchedulerJobInfo> {
    this.advanceSimulation();
    const job = this.jobs.get(schedulerJobId);
    if (!job) throw new Error(`Job ${schedulerJobId} not found in scheduler`);
    if (TERMINAL.includes(job.status)) {
      throw new Error(`Cannot cancel job in terminal state: ${job.status}`);
    }

    const fraction = job.startedAt === null ? 0 : this.clamp01((this.clock - job.startedAt) / this.executionMs);
    job.status = 'Cancelled';
    job.finishedAt = this.clock;
    job.progress = Math.floor(fraction * 100);
    job.chargedFraction = fraction;
    job.failureReason = null;

    // Freed capacity may let the next waiting job start straight away.
    this.advanceSimulation(new Date(this.clock));
    return this.toInfo(job);
  }

  getResultReferences(): JobResultReferences {
    return {
      available: false,
      message: 'Simulated execution: the mock scheduler does not produce logs or output files.',
      references: [],
    };
  }

  async getAvailability(): Promise<ClusterResourceAvailability> {
    this.advanceSimulation();
    const cap = this.capacity;
    const free = this.freeCapacity();
    const all = Array.from(this.jobs.values());
    return {
      cpu: { available: free.cpu, total: cap.cpu },
      gpu: { available: free.gpu, total: cap.gpu },
      ramGb: { available: free.ramGb, total: cap.ramGb },
      cluster: 'Operational',
      scheduler: 'Mock Slurm',
      runningJobs: all.filter((j) => j.status === 'Running').length,
      queuedJobs: all.filter((j) => j.status === 'Pending').length,
    };
  }

  /**
   * Replay queue events up to `now` (defaults to the wall clock; never moves backwards).
   * Tests pass a future date to fast-forward.
   */
  advanceSimulation(now: Date = new Date()): void {
    const end = Math.max(this.clock, now.getTime());
    let t = this.clock;

    for (;;) {
      // 1. Finish running jobs whose run time is over.
      for (const job of this.jobs.values()) {
        if (job.status !== 'Running' || job.startedAt === null) continue;
        const finish = this.finishTime(job);
        if (finish <= t) {
          const failed = !!job.sub.simulateFailure;
          job.status = failed ? 'Failed' : 'Completed';
          job.finishedAt = finish;
          job.progress = failed ? 50 : 100;
          job.chargedFraction = failed ? MOCK_CHARGE.Failed : MOCK_CHARGE.Completed;
          job.failureReason = failed ? 'Simulated failure (mock scheduler)' : null;
        }
      }

      // 2. Start waiting jobs in submission order (strict FIFO: stop at the first that does not fit).
      const waiting = Array.from(this.jobs.values())
        .filter((j) => j.status === 'Pending')
        .sort((a, b) => a.submittedAt - b.submittedAt);
      for (const job of waiting) {
        if (job.submittedAt + this.queueDelayMs > t) break;
        const free = this.freeCapacity();
        if (job.sub.cpu > free.cpu || job.sub.gpu > free.gpu || job.sub.ramGb > free.ramGb) break;
        job.status = 'Running';
        job.startedAt = t;
      }

      // 3. Jump to the next event inside the window, if any.
      const next = Array.from(this.jobs.values())
        .flatMap((j) => {
          if (j.status === 'Running' && j.startedAt !== null) return [this.finishTime(j)];
          if (j.status === 'Pending') return [j.submittedAt + this.queueDelayMs];
          return [];
        })
        .filter((time) => time > t && time <= end);
      if (next.length === 0) break;
      t = Math.min(...next);
    }

    this.clock = end;
    for (const job of this.jobs.values()) {
      if (job.status === 'Running' && job.startedAt !== null) {
        job.progress = Math.min(99, Math.max(0, Math.floor(((end - job.startedAt) / this.executionMs) * 100)));
      }
    }
  }

  /** Forget every job (tests, or simulating a scheduler restart). */
  clear(): void {
    this.jobs.clear();
    this.clock = Date.now();
  }

  // ---------------------------------------------------------------- helpers
  private finishTime(job: MockJob): number {
    return (job.startedAt ?? 0) + this.executionMs * (job.sub.simulateFailure ? 0.5 : 1);
  }

  private freeCapacity() {
    const cap = this.capacity;
    const used = { cpu: 0, gpu: 0, ramGb: 0 };
    for (const j of this.jobs.values()) {
      if (j.status !== 'Running') continue;
      used.cpu += j.sub.cpu;
      used.gpu += j.sub.gpu;
      used.ramGb += j.sub.ramGb;
    }
    return {
      cpu: Math.max(0, cap.cpu - used.cpu),
      gpu: Math.max(0, cap.gpu - used.gpu),
      ramGb: Math.max(0, cap.ramGb - used.ramGb),
    };
  }

  private clamp01(n: number): number {
    return Math.min(1, Math.max(0, n));
  }

  private toInfo(job: MockJob): SchedulerJobInfo {
    const date = (ms: number | null) => (ms === null ? null : new Date(ms));
    return {
      schedulerJobId: job.schedulerJobId,
      platformJobId: job.sub.jobId,
      status: job.status,
      submittedAt: new Date(job.submittedAt),
      startedAt: date(job.startedAt),
      finishedAt: date(job.finishedAt),
      progress: job.progress,
      failureReason: job.failureReason,
      chargedFraction: TERMINAL.includes(job.status) ? job.chargedFraction : 0,
    };
  }
}
