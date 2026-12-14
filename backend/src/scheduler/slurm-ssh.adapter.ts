import { Injectable, Logger, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { readFileSync } from 'fs';
import { Client } from 'ssh2';
import { getConfig } from '../config/config';
import {
  ClusterResourceAvailability,
  JobResultReferences,
  SchedulerJobInfo,
  SchedulerJobStatus,
  SchedulerJobSubmission,
  SchedulerPort,
} from './scheduler.port';
import {
  RawSlurmJob,
  clamp01,
  mapSlurmState,
  matchesFingerprint,
  parseNodeLines,
  parseSacctLine,
  parseSbatchOutput,
  parseSqueueLine,
  sanitizeJobName,
  shellQuote,
} from './slurm-parsers';

const TERMINAL: SchedulerJobStatus[] = ['Completed', 'Failed', 'Cancelled'];
const STATUS_CACHE_MS = 1500;
const EPOCH = 'SLURM_TIME_FORMAT=%s'; // makes Slurm print epoch seconds (no time-zone guessing)

interface Resolved {
  info: SchedulerJobInfo;
  elapsedSeconds: number | null;
  limitSeconds: number | null;
}

/**
 * Real Slurm adapter: runs sbatch / squeue / sacct / scancel / scontrol over one reusable SSH connection
 * to the cluster login node. Selected with SCHEDULER_MODE=slurm.
 *
 * Billing: chargedFraction = elapsed / requested wall time (what was actually used), for every end state.
 */
@Injectable()
export class SlurmSshAdapter implements SchedulerPort, OnModuleDestroy {
  private readonly logger = new Logger(SlurmSshAdapter.name);
  private client: Client | null = null;
  private connecting: Promise<Client> | null = null;
  private readonly cache = new Map<string, { at: number; value: Resolved | null }>();

  /** Not used with a real scheduler (Slurm keeps its own clock). */
  advanceSimulation(): void {}

  onModuleDestroy() {
    this.client?.end();
    this.client = null;
  }

  // ---------------------------------------------------------------- SSH plumbing
  private getClient(): Promise<Client> {
    if (this.client) return Promise.resolve(this.client);
    if (this.connecting) return this.connecting;

    const cfg = getConfig().slurm;
    if (!cfg.host || !cfg.username) {
      throw new ServiceUnavailableException('Slurm SSH is not configured (SLURM_SSH_HOST / SLURM_SSH_USER).');
    }
    const privateKey = cfg.privateKey ?? (cfg.privateKeyPath ? readFileSync(cfg.privateKeyPath) : undefined);
    if (!privateKey && !cfg.password) {
      throw new ServiceUnavailableException('Slurm SSH needs SLURM_SSH_PRIVATE_KEY(_PATH) or SLURM_SSH_PASSWORD.');
    }
    if (!cfg.hostKeyFingerprint) {
      this.logger.warn('SLURM_SSH_HOST_KEY_SHA256 is not set: the cluster host key is NOT being verified.');
    }

    this.connecting = new Promise<Client>((resolve, reject) => {
      const c = new Client();
      c.on('ready', () => {
        this.client = c;
        this.connecting = null;
        this.logger.log(`Connected to Slurm login node ${cfg.host}:${cfg.port}`);
        resolve(c);
      });
      c.on('error', (err) => {
        this.logger.error(`SSH error: ${err.message}`);
        if (this.client === c) this.client = null;
        this.connecting = null;
        reject(err);
      });
      c.on('close', () => {
        if (this.client === c) this.client = null;
      });
      c.connect({
        host: cfg.host,
        port: cfg.port,
        username: cfg.username,
        privateKey,
        passphrase: cfg.passphrase,
        password: cfg.password,
        readyTimeout: 15_000,
        keepaliveInterval: 15_000,
        ...(cfg.hostKeyFingerprint
          ? { hostHash: 'sha256' as const, hostVerifier: (hash: string) => matchesFingerprint(hash, cfg.hostKeyFingerprint!) }
          : {}),
      });
    });
    return this.connecting;
  }

  private async exec(command: string, timeoutMs = 20_000): Promise<{ stdout: string; stderr: string; code: number }> {
    const client = await this.getClient();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`SSH command timed out: ${command.split(' ')[0]}`)), timeoutMs);
      client.exec(command, (err, stream) => {
        if (err) {
          clearTimeout(timer);
          this.client = null;
          return reject(err);
        }
        let stdout = '';
        let stderr = '';
        stream.on('data', (d: Buffer) => (stdout += d.toString()));
        stream.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
        stream.on('close', (code: number | null) => {
          clearTimeout(timer);
          resolve({ stdout, stderr, code: code ?? 0 });
        });
      });
    });
  }

  // ---------------------------------------------------------------- SchedulerPort
  async submit(sub: SchedulerJobSubmission): Promise<SchedulerJobInfo> {
    const cfg = getConfig().slurm;
    const int = (n: number) => String(Math.trunc(Number(n)));
    const args = [
      'sbatch',
      '--parsable',
      `--job-name=${sanitizeJobName(sub.name)}`,
      `--cpus-per-task=${int(sub.cpu)}`,
      `--mem=${int(sub.ramGb)}G`,
      `--time=${int(sub.runtimeMinutes)}`,
      `--comment=${sub.jobId}`,
    ];
    if (sub.gpu > 0) args.push(`--gres=${cfg.gpuGres}:${int(sub.gpu)}`);
    const partition = sub.gpu > 0 ? cfg.gpuPartition ?? cfg.partition : cfg.partition;
    if (partition) args.push(`--partition=${partition}`);
    if (cfg.account) args.push(`--account=${cfg.account}`);
    if (cfg.outputDir) {
      // %j is expanded by Slurm to the job ID; getResultReferences builds the same paths.
      args.push(`--output=${cfg.outputDir}/unicompute-%j.out`, `--error=${cfg.outputDir}/unicompute-%j.err`);
    }
    // Users cannot upload scripts yet, so every job runs the operator-configured command.
    args.push(`--wrap=${cfg.wrapCommand}`);

    const res = await this.exec(args.map((a, i) => (i === 0 || a === '--parsable' ? a : shellQuote(a))).join(' '));
    if (res.code !== 0) throw new Error(`sbatch failed: ${res.stderr.trim() || res.stdout.trim()}`);

    const schedulerJobId = parseSbatchOutput(res.stdout);
    this.logger.log(`Submitted Slurm job ${schedulerJobId} for platform job ${sub.jobId}`);
    return {
      schedulerJobId,
      platformJobId: sub.jobId,
      status: 'Pending',
      submittedAt: new Date(),
      startedAt: null,
      finishedAt: null,
      progress: 0,
      failureReason: null,
      chargedFraction: 0,
    };
  }

  async getStatus(schedulerJobId: string): Promise<SchedulerJobInfo | null> {
    const hit = this.cache.get(schedulerJobId);
    if (hit && Date.now() - hit.at < STATUS_CACHE_MS) return hit.value?.info ?? null;
    const value = await this.resolve(schedulerJobId);
    this.cache.set(schedulerJobId, { at: Date.now(), value });
    return value?.info ?? null;
  }

  async cancel(schedulerJobId: string): Promise<SchedulerJobInfo> {
    this.cache.delete(schedulerJobId);
    const before = await this.resolve(schedulerJobId);
    if (!before) throw new Error(`Job ${schedulerJobId} not found in scheduler`);
    if (TERMINAL.includes(before.info.status)) {
      throw new Error(`Cannot cancel job in terminal state: ${before.info.status}`);
    }

    const res = await this.exec(`scancel ${schedulerJobId}`);
    if (res.code !== 0) throw new Error(`scancel failed: ${res.stderr.trim()}`);

    const fraction = before.info.status === 'Pending' ? 0 : this.fraction(before.elapsedSeconds, before.limitSeconds, 0);
    return {
      ...before.info,
      status: 'Cancelled',
      finishedAt: new Date(),
      progress: Math.floor(fraction * 100),
      failureReason: null,
      chargedFraction: fraction,
    };
  }

  getResultReferences(schedulerJobId: string, started: boolean): JobResultReferences {
    const dir = getConfig().slurm.outputDir;
    if (!dir) {
      return { available: false, message: 'Output locations are not configured for this cluster yet.', references: [] };
    }
    if (!started) {
      return { available: false, message: 'Logs and output appear here once the job starts running.', references: [] };
    }
    // Only numeric Slurm IDs are ever stored; refuse anything else rather than build a path from it.
    if (!/^\d+$/.test(schedulerJobId)) {
      return { available: false, message: 'No output location is recorded for this job.', references: [] };
    }
    return {
      available: true,
      message: null,
      references: [
        { kind: 'stdout', label: 'Standard output', location: `${dir}/unicompute-${schedulerJobId}.out` },
        { kind: 'stderr', label: 'Error log', location: `${dir}/unicompute-${schedulerJobId}.err` },
      ],
    };
  }

  async getAvailability(): Promise<ClusterResourceAvailability> {
    const nodes = await this.exec('scontrol show node -o');
    if (nodes.code !== 0) throw new Error(`scontrol failed: ${nodes.stderr.trim()}`);
    const t = parseNodeLines(nodes.stdout);

    let running = 0;
    let queued = 0;
    const jobs = await this.exec(`squeue -h -o '%T'`);
    if (jobs.code === 0) {
      for (const line of jobs.stdout.split('\n')) {
        const s = line.trim().toUpperCase();
        if (s === 'RUNNING' || s === 'COMPLETING') running++;
        else if (s === 'PENDING') queued++;
      }
    }
    return {
      cpu: { available: Math.max(0, t.cpuTotal - t.cpuAlloc), total: t.cpuTotal },
      gpu: { available: Math.max(0, t.gpuTotal - t.gpuAlloc), total: t.gpuTotal },
      ramGb: { available: Math.max(0, t.memTotalGb - t.memAllocGb), total: t.memTotalGb },
      cluster: 'Operational',
      scheduler: 'Slurm',
      runningJobs: running,
      queuedJobs: queued,
    };
  }

  // ---------------------------------------------------------------- helpers
  /** squeue knows active jobs without any accounting setup; sacct covers finished jobs. */
  private async resolve(id: string): Promise<Resolved | null> {
    if (!/^\d+$/.test(id)) return null;

    const sq = await this.exec(`${EPOCH} squeue -h -j ${id} -o '%T|%V|%S|%M|%l|%k'`);
    const sqLine = sq.code === 0 ? sq.stdout.split('\n').find((l) => l.trim()) : undefined;
    if (sqLine) return this.build(id, parseSqueueLine(sqLine));

    const sa = await this.exec(`${EPOCH} sacct -j ${id} -n -P -X -o State,Submit,Start,End,ElapsedRaw,TimelimitRaw`);
    const saLine = sa.code === 0 ? sa.stdout.split('\n').find((l) => l.trim()) : undefined;
    return saLine ? this.build(id, parseSacctLine(saLine)) : null;
  }

  private fraction(elapsed: number | null, limit: number | null, fallback: number): number {
    return elapsed !== null && limit ? clamp01(elapsed / limit) : fallback;
  }

  private build(id: string, raw: RawSlurmJob): Resolved {
    const status = mapSlurmState(raw.state);
    if (!status) throw new Error(`Unrecognised Slurm state "${raw.state}" for job ${id}`);

    const terminal = TERMINAL.includes(status);
    const fallback = status === 'Completed' ? 1 : status === 'Failed' ? 0.5 : 0;
    const used = this.fraction(raw.elapsedSeconds, raw.limitSeconds, status === 'Running' ? 0 : fallback);
    const charged = !terminal || !raw.startedAt ? 0 : used;

    const progress =
      status === 'Completed' ? 100 : status === 'Running' ? Math.min(99, Math.floor(used * 100)) : terminal ? Math.floor(used * 100) : 0;

    return {
      elapsedSeconds: raw.elapsedSeconds,
      limitSeconds: raw.limitSeconds,
      info: {
        schedulerJobId: id,
        platformJobId: raw.comment,
        status,
        submittedAt: raw.submittedAt ?? new Date(),
        startedAt: raw.startedAt,
        finishedAt: terminal ? raw.finishedAt ?? new Date() : null,
        progress,
        failureReason: status === 'Failed' ? `Slurm reported state ${raw.state.trim()}` : null,
        chargedFraction: charged,
      },
    };
  }
}
