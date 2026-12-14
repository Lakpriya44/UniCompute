import { SchedulerJobStatus } from './scheduler.port';

/** Single-quote a value for a POSIX shell. */
export const shellQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

export function sanitizeJobName(name: string): string {
  const s = name.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
  return s || 'unicompute-job';
}

export function parseSbatchOutput(out: string): string {
  const m = /^(\d+)/.exec(out.trim());
  if (!m) throw new Error(`Unexpected sbatch output: ${out.trim() || '(empty)'}`);
  return m[1];
}

/** "D-HH:MM:SS", "HH:MM:SS", "MM:SS" -> seconds. UNLIMITED/INVALID/etc -> null. */
export function parseSlurmDuration(value: string): number | null {
  const s = value.trim();
  if (!s || !/^[\d:-]+$/.test(s)) return null;
  const [dayPart, timePart] = s.includes('-') ? s.split('-') : [undefined, s];
  const parts = timePart.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n)) || parts.length < 2 || parts.length > 3) return null;
  const [h, m, sec] = parts.length === 3 ? parts : [0, parts[0], parts[1]];
  return (dayPart ? Number(dayPart) * 86400 : 0) + h * 3600 + m * 60 + sec;
}

/** Slurm job state (may carry suffixes such as "CANCELLED by 1000" or "CANCELLED+") -> platform status. */
export function mapSlurmState(raw: string): SchedulerJobStatus | null {
  const s = raw.trim().split(/[\s+]/)[0].toUpperCase();
  switch (s) {
    case 'PENDING':
    case 'CONFIGURING':
    case 'REQUEUED':
    case 'REQUEUE_HOLD':
    case 'REQUEUE_FED':
    case 'RESV_DEL_HOLD':
      return 'Pending';
    case 'RUNNING':
    case 'COMPLETING':
    case 'SUSPENDED':
    case 'STOPPED':
    case 'SIGNALING':
    case 'RESIZING':
      return 'Running';
    case 'COMPLETED':
      return 'Completed';
    case 'CANCELLED':
    case 'REVOKED':
      return 'Cancelled';
    case 'FAILED':
    case 'TIMEOUT':
    case 'NODE_FAIL':
    case 'OUT_OF_MEMORY':
    case 'BOOT_FAIL':
    case 'DEADLINE':
    case 'PREEMPTED':
    case 'SPECIAL_EXIT':
      return 'Failed';
    default:
      return null;
  }
}

/** Epoch seconds (we run Slurm tools with SLURM_TIME_FORMAT=%s so there is no time-zone ambiguity). */
export function parseEpoch(v: string | undefined): Date | null {
  return v && /^\d{9,}$/.test(v.trim()) ? new Date(Number(v.trim()) * 1000) : null;
}

export interface RawSlurmJob {
  state: string;
  submittedAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  elapsedSeconds: number | null;
  limitSeconds: number | null;
  comment: string;
}

/** squeue -o '%T|%V|%S|%M|%l|%k' */
export function parseSqueueLine(line: string): RawSlurmJob {
  const [state = '', submit, start, elapsed = '', limit = '', comment = ''] = line.trim().split('|');
  return {
    state,
    submittedAt: parseEpoch(submit),
    startedAt: parseEpoch(start),
    finishedAt: null,
    elapsedSeconds: parseSlurmDuration(elapsed),
    limitSeconds: parseSlurmDuration(limit),
    comment: comment.trim(),
  };
}

/** sacct -n -P -X -o State,Submit,Start,End,ElapsedRaw,TimelimitRaw */
export function parseSacctLine(line: string): RawSlurmJob {
  const [state = '', submit, start, end, elapsed = '', limitMin = ''] = line.trim().split('|');
  const n = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : null);
  const limit = n(limitMin);
  return {
    state,
    submittedAt: parseEpoch(submit),
    startedAt: parseEpoch(start),
    finishedAt: parseEpoch(end),
    elapsedSeconds: n(elapsed),
    limitSeconds: limit === null ? null : limit * 60,
    comment: '',
  };
}

export const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export interface NodeTotals {
  cpuTotal: number;
  cpuAlloc: number;
  memTotalGb: number;
  memAllocGb: number;
  gpuTotal: number;
  gpuAlloc: number;
}

export function parseGpuCount(gres: string | undefined): number {
  if (!gres) return 0;
  let total = 0;
  for (const m of gres.matchAll(/gpu(?::[^:,(]+)?:(\d+)/g)) total += Number(m[1]);
  return total;
}

/** `scontrol show node -o` (one node per line, key=value pairs). Unavailable nodes are excluded. */
export function parseNodeLines(output: string): NodeTotals {
  const t: NodeTotals = { cpuTotal: 0, cpuAlloc: 0, memTotalGb: 0, memAllocGb: 0, gpuTotal: 0, gpuAlloc: 0 };
  for (const line of output.split('\n').filter((l) => l.trim())) {
    const kv: Record<string, string> = {};
    for (const m of line.matchAll(/(\w+)=(\S+)/g)) kv[m[1]] = m[2];
    if (/DOWN|DRAIN|FAIL|NOT_RESPONDING|INVAL|FUTURE|POWERED_DOWN/i.test(kv.State ?? '')) continue;
    t.cpuTotal += Number(kv.CPUTot) || 0;
    t.cpuAlloc += Number(kv.CPUAlloc) || 0;
    t.memTotalGb += Math.floor((Number(kv.RealMemory) || 0) / 1024);
    t.memAllocGb += Math.floor((Number(kv.AllocMem) || 0) / 1024);
    t.gpuTotal += parseGpuCount(kv.Gres);
    t.gpuAlloc += parseGpuCount(kv.GresUsed);
  }
  return t;
}

/** Compare ssh2's hex host-key hash with an expected fingerprint (hex, or base64 as printed by ssh-keygen). */
export function matchesFingerprint(hexHash: string, expected: string): boolean {
  const norm = expected.trim().replace(/^SHA256:/i, '');
  const hex = hexHash.toLowerCase();
  const b64 = Buffer.from(hex, 'hex').toString('base64').replace(/=+$/, '');
  return norm.replace(/:/g, '').toLowerCase() === hex || norm.replace(/=+$/, '') === b64;
}
