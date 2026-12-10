import { Logger } from '@nestjs/common';
import { getConfig } from '../config/config';
import { MockSchedulerAdapter } from './mock-scheduler.adapter';
import {
  ClusterResourceAvailability,
  SchedulerCommandEntry,
  SchedulerCommandLog,
  SchedulerJobInfo,
  SchedulerJobStatus,
  SchedulerJobSubmission,
  SchedulerPort,
} from './scheduler.port';
import { buildSlurmScript, formatWallTime, scriptPath, slurmCommands } from './slurm-script';

/** Keep the logs of this many recent jobs in memory. */
const MAX_LOGS = 500;

interface DryRunRecord {
  log: SchedulerCommandLog;
  runtimeMinutes: number;
  lastStatus: SchedulerJobStatus;
}

/** Slurm prints times like 2026-12-10T05:40:01 (server local time, no zone). */
const slurmTime = (d: Date | null) => {
  if (!d) return 'Unknown';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
const elapsedSeconds = (info: SchedulerJobInfo, now = new Date()) =>
  info.startedAt ? Math.max(0, Math.round(((info.finishedAt ?? now).getTime() - info.startedAt.getTime()) / 1000)) : 0;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * SCHEDULER_MODE=dry-run.
 *
 * Job states come from the mock simulator, but every step also records the exact
 * batch script and Slurm command the real adapter would run, with realistic
 * (simulated) Slurm output. Nothing is sent over SSH. The commands are printed in
 * the backend terminal and returned by GET /jobs/:id/slurm.
 */
export class SlurmDryRunAdapter implements SchedulerPort {
  private readonly logger = new Logger('SlurmDryRun');
  private readonly records = new Map<string, DryRunRecord>();

  constructor(private readonly mock: MockSchedulerAdapter) {}

  async submit(sub: SchedulerJobSubmission): Promise<SchedulerJobInfo> {
    const info = await this.mock.submit(sub);
    const slurmJobId = info.schedulerJobId.replace(/^slurm-/, '');
    const script = buildSlurmScript(sub, getConfig().slurm);
    const record: DryRunRecord = {
      runtimeMinutes: sub.runtimeMinutes,
      lastStatus: info.status,
      log: {
        mode: 'dry-run',
        schedulerJobId: info.schedulerJobId,
        slurmJobId,
        scriptPath: scriptPath(sub.jobId),
        script,
        commands: [],
      },
    };
    this.remember(info.schedulerJobId, record);

    this.add(record, 'Upload the generated batch script', `${slurmCommands.writeScript(sub.jobId)} <<'EOF'\n${script}EOF`, '');
    this.add(record, 'Submit to the Slurm queue', slurmCommands.sbatch(sub.jobId), slurmJobId);
    this.add(record, 'Check the queue', slurmCommands.squeue(slurmJobId), this.squeueLine(info, record));
    this.print(record, `submitted platform job ${sub.jobId}`);
    return info;
  }

  async getStatus(schedulerJobId: string): Promise<SchedulerJobInfo | null> {
    const info = await this.mock.getStatus(schedulerJobId);
    const record = this.records.get(schedulerJobId);
    if (info && record && info.status !== record.lastStatus) {
      record.lastStatus = info.status;
      const id = record.log.slurmJobId;
      if (info.status === 'Running') {
        this.add(record, 'Job started: resources allocated', slurmCommands.squeue(id), this.squeueLine(info, record));
      } else if (info.status === 'Completed' || info.status === 'Failed') {
        this.add(record, 'Job left the queue: read its final state', slurmCommands.squeue(id), '');
        this.add(record, 'Read the final state from accounting', slurmCommands.sacct(id), this.sacctLine(info, record));
      }
      this.print(record, `status changed to ${info.status}`);
    }
    return info;
  }

  async cancel(schedulerJobId: string): Promise<SchedulerJobInfo> {
    const info = await this.mock.cancel(schedulerJobId);
    const record = this.records.get(schedulerJobId);
    if (record) {
      record.lastStatus = info.status;
      const id = record.log.slurmJobId;
      this.add(record, 'Cancel the job', slurmCommands.scancel(id), '');
      this.add(record, 'Confirm the cancellation', slurmCommands.sacct(id), this.sacctLine(info, record));
      this.print(record, 'cancelled by the user');
    }
    return info;
  }

  getAvailability(): Promise<ClusterResourceAvailability> {
    return this.mock.getAvailability();
  }

  advanceSimulation(now?: Date): void {
    this.mock.advanceSimulation(now);
  }

  getCommandLog(schedulerJobId: string): SchedulerCommandLog | null {
    const record = this.records.get(schedulerJobId);
    return record ? { ...record.log, commands: [...record.log.commands] } : null;
  }

  /** Tests: forget all jobs and logs. */
  clear(): void {
    this.records.clear();
    this.mock.clear();
  }

  // ---------------------------------------------------------------- helpers
  private remember(id: string, record: DryRunRecord) {
    this.records.set(id, record);
    if (this.records.size > MAX_LOGS) this.records.delete(this.records.keys().next().value as string);
  }

  private add(record: DryRunRecord, step: string, command: string, output: string) {
    const entry: SchedulerCommandEntry = { at: new Date().toISOString(), step, command, output };
    record.log.commands.push(entry);
  }

  /** Same columns as SlurmSshAdapter asks for: %T|%V|%S|%M|%l|%k */
  private squeueLine(info: SchedulerJobInfo, record: DryRunRecord): string {
    const state = info.status === 'Running' ? 'RUNNING' : 'PENDING';
    const start = info.status === 'Running' ? slurmTime(info.startedAt) : 'N/A';
    return [state, slurmTime(info.submittedAt), start, mmss(elapsedSeconds(info)), formatWallTime(record.runtimeMinutes), info.platformJobId].join('|');
  }

  /** Same columns as SlurmSshAdapter asks for: State,Submit,Start,End,ElapsedRaw,TimelimitRaw */
  private sacctLine(info: SchedulerJobInfo, record: DryRunRecord): string {
    const state = { Completed: 'COMPLETED', Failed: 'FAILED', Cancelled: 'CANCELLED', Running: 'RUNNING', Pending: 'PENDING' }[info.status];
    const start = info.startedAt ? slurmTime(info.startedAt) : 'None';
    return [state, slurmTime(info.submittedAt), start, slurmTime(info.finishedAt), elapsedSeconds(info), record.runtimeMinutes].join('|');
  }

  /** Print the newest commands to the backend terminal so the audience can watch them. */
  private print(record: DryRunRecord, what: string) {
    const fresh = record.log.commands.slice(record.log.commands.findIndex((c) => c === this.lastPrinted.get(record)) + 1);
    if (fresh.length === 0) return;
    this.lastPrinted.set(record, fresh[fresh.length - 1]);
    const body = fresh
      .map((c) => `  # ${c.step}\n  $ ${c.command.replace(/\n/g, '\n    ')}${c.output ? `\n  ${c.output}` : ''}`)
      .join('\n\n');
    this.logger.log(`Slurm job ${record.log.slurmJobId}: ${what} (DRY RUN, nothing sent to a cluster)\n${body}\n`);
  }
  private readonly lastPrinted = new WeakMap<DryRunRecord, SchedulerCommandEntry>();
}
