import { SlurmSshAdapter } from '../src/scheduler/slurm-ssh.adapter';
import {
  mapSlurmState,
  matchesFingerprint,
  parseGpuCount,
  parseNodeLines,
  parseSacctLine,
  parseSbatchOutput,
  parseSlurmDuration,
  parseSqueueLine,
  sanitizeJobName,
  shellQuote,
} from '../src/scheduler/slurm-parsers';

describe('Slurm parsers', () => {
  it('parses sbatch --parsable output', () => {
    expect(parseSbatchOutput('4242\n')).toBe('4242');
    expect(parseSbatchOutput('4242;cluster1\n')).toBe('4242');
    expect(() => parseSbatchOutput('sbatch: error: invalid')).toThrow(/Unexpected sbatch output/);
  });

  it('parses Slurm durations', () => {
    expect(parseSlurmDuration('00:00:30')).toBe(30);
    expect(parseSlurmDuration('05:10')).toBe(310);
    expect(parseSlurmDuration('1-02:03:04')).toBe(86400 + 7384);
    expect(parseSlurmDuration('UNLIMITED')).toBeNull();
    expect(parseSlurmDuration('')).toBeNull();
  });

  it('maps Slurm states', () => {
    expect(mapSlurmState('PENDING')).toBe('Pending');
    expect(mapSlurmState('RUNNING')).toBe('Running');
    expect(mapSlurmState('COMPLETING')).toBe('Running');
    expect(mapSlurmState('COMPLETED')).toBe('Completed');
    expect(mapSlurmState('CANCELLED by 1000')).toBe('Cancelled');
    expect(mapSlurmState('CANCELLED+')).toBe('Cancelled');
    for (const s of ['FAILED', 'TIMEOUT', 'NODE_FAIL', 'OUT_OF_MEMORY']) expect(mapSlurmState(s)).toBe('Failed');
    expect(mapSlurmState('WEIRD')).toBeNull();
  });

  it('parses squeue and sacct lines (epoch seconds)', () => {
    const sq = parseSqueueLine('RUNNING|1700000000|1700000010|00:00:30|00:10:00|abc-123');
    expect(sq).toMatchObject({ state: 'RUNNING', elapsedSeconds: 30, limitSeconds: 600, comment: 'abc-123' });
    expect(sq.startedAt?.getTime()).toBe(1700000010_000);

    const sa = parseSacctLine('COMPLETED|1700000000|1700000010|1700000130|120|10');
    expect(sa).toMatchObject({ elapsedSeconds: 120, limitSeconds: 600 });
    expect(sa.finishedAt?.getTime()).toBe(1700000130_000);
    expect(parseSacctLine('PENDING|1700000000|Unknown|Unknown|0|10').startedAt).toBeNull();
  });

  it('counts GPUs in GRES strings and totals usable nodes only', () => {
    expect(parseGpuCount('gpu:a100:4')).toBe(4);
    expect(parseGpuCount('gpu:2')).toBe(2);
    expect(parseGpuCount('gpu:a100:2(IDX:0-1)')).toBe(2);
    expect(parseGpuCount('(null)')).toBe(0);

    const out = [
      'NodeName=n1 CPUTot=64 CPUAlloc=16 RealMemory=262144 AllocMem=65536 Gres=gpu:a100:4 GresUsed=gpu:a100:1(IDX:0) State=MIXED',
      'NodeName=n2 CPUTot=64 CPUAlloc=0 RealMemory=262144 AllocMem=0 Gres=gpu:a100:4 GresUsed=gpu:a100:0(IDX:N/A) State=IDLE',
      'NodeName=n3 CPUTot=64 CPUAlloc=0 RealMemory=262144 AllocMem=0 Gres=(null) GresUsed=(null) State=DOWN*',
    ].join('\n');
    expect(parseNodeLines(out)).toEqual({ cpuTotal: 128, cpuAlloc: 16, memTotalGb: 512, memAllocGb: 64, gpuTotal: 8, gpuAlloc: 1 });
  });

  it('quotes shell input and sanitises job names', () => {
    expect(shellQuote(`a'b`)).toBe(`'a'\\''b'`);
    expect(sanitizeJobName('My Job; rm -rf /')).toBe('My_Job_rm_-rf');
    expect(sanitizeJobName('$$$')).toBe('unicompute-job');
  });

  it('matches SSH host-key fingerprints in hex or base64 form', () => {
    const hex = Buffer.from('hello-host-key').toString('hex');
    const b64 = Buffer.from('hello-host-key').toString('base64').replace(/=+$/, '');
    expect(matchesFingerprint(hex, hex.toUpperCase())).toBe(true);
    expect(matchesFingerprint(hex, `SHA256:${b64}`)).toBe(true);
    expect(matchesFingerprint(hex, 'SHA256:wrong')).toBe(false);
  });
});

describe('SlurmSshAdapter (SSH stubbed)', () => {
  let adapter: SlurmSshAdapter;
  let exec: jest.Mock;
  const ok = (stdout: string) => ({ stdout, stderr: '', code: 0 });
  const fail = (stderr = 'Invalid job id specified') => ({ stdout: '', stderr, code: 1 });

  beforeEach(() => {
    adapter = new SlurmSshAdapter();
    exec = jest.fn();
    (adapter as any).exec = exec;
  });

  it('submits with sbatch, quoting every dynamic argument', async () => {
    exec.mockResolvedValueOnce(ok('4242\n'));
    const info = await adapter.submit({
      jobId: 'uuid-1',
      name: 'My Job; rm -rf /',
      workload: 'Machine learning',
      cpu: 8,
      gpu: 2,
      ramGb: 32,
      runtimeMinutes: 90,
    });
    expect(info).toMatchObject({ schedulerJobId: '4242', platformJobId: 'uuid-1', status: 'Pending' });
    const cmd: string = exec.mock.calls[0][0];
    expect(cmd.startsWith('sbatch --parsable ')).toBe(true);
    expect(cmd).toContain(`'--job-name=My_Job_rm_-rf'`);
    expect(cmd).toContain(`'--cpus-per-task=8'`);
    expect(cmd).toContain(`'--mem=32G'`);
    expect(cmd).toContain(`'--time=90'`);
    expect(cmd).toContain(`'--gres=gpu:2'`);
    expect(cmd).toContain(`'--wrap=hostname && sleep 30'`);
    expect(cmd).not.toContain('rm -rf /');
  });

  describe('output and result references', () => {
    afterEach(() => {
      delete process.env.SLURM_OUTPUT_DIR;
    });

    it('does not set --output and reports no references when SLURM_OUTPUT_DIR is unset', async () => {
      exec.mockResolvedValueOnce(ok('4243\n'));
      await adapter.submit({ jobId: 'u', name: 'n', workload: 'w', cpu: 1, gpu: 0, ramGb: 1, runtimeMinutes: 1 });
      expect(exec.mock.calls[0][0]).not.toContain('--output');
      expect(adapter.getResultReferences('4243', true)).toMatchObject({ available: false, references: [] });
    });

    it('writes stdout/stderr to SLURM_OUTPUT_DIR and returns matching references once started', async () => {
      process.env.SLURM_OUTPUT_DIR = '/scratch/unicompute/';
      exec.mockResolvedValueOnce(ok('4244\n'));
      await adapter.submit({ jobId: 'u', name: 'n', workload: 'w', cpu: 1, gpu: 0, ramGb: 1, runtimeMinutes: 1 });
      const cmd: string = exec.mock.calls[0][0];
      expect(cmd).toContain(`'--output=/scratch/unicompute/unicompute-%j.out'`);
      expect(cmd).toContain(`'--error=/scratch/unicompute/unicompute-%j.err'`);

      expect(adapter.getResultReferences('4244', false)).toMatchObject({ available: false, message: expect.stringMatching(/starts running/) });
      expect(adapter.getResultReferences('4244', true)).toEqual({
        available: true,
        message: null,
        references: [
          { kind: 'stdout', label: 'Standard output', location: '/scratch/unicompute/unicompute-4244.out' },
          { kind: 'stderr', label: 'Error log', location: '/scratch/unicompute/unicompute-4244.err' },
        ],
      });
      expect(adapter.getResultReferences('../etc', true)).toMatchObject({ available: false, references: [] });
    });

    it('rejects a relative or unsafe SLURM_OUTPUT_DIR', () => {
      process.env.SLURM_OUTPUT_DIR = 'out; rm -rf ~';
      expect(() => adapter.getResultReferences('1', true)).toThrow(/SLURM_OUTPUT_DIR/);
    });
  });

  it('surfaces sbatch failures', async () => {
    exec.mockResolvedValueOnce({ stdout: '', stderr: 'sbatch: error: Batch job submission failed', code: 1 });
    await expect(
      adapter.submit({ jobId: 'x', name: 'n', workload: 'w', cpu: 1, gpu: 0, ramGb: 1, runtimeMinutes: 1 })
    ).rejects.toThrow(/sbatch failed/);
  });

  it('reads a running job from squeue', async () => {
    exec.mockResolvedValueOnce(ok('RUNNING|1700000000|1700000010|00:00:30|00:10:00|uuid-1\n'));
    const info = await adapter.getStatus('4242');
    expect(info).toMatchObject({ status: 'Running', platformJobId: 'uuid-1', progress: 5, chargedFraction: 0 });
  });

  it('falls back to sacct for finished jobs and bills by elapsed fraction', async () => {
    exec.mockResolvedValueOnce(fail()).mockResolvedValueOnce(ok('COMPLETED|1700000000|1700000010|1700000130|120|10\n'));
    const done = await adapter.getStatus('4242');
    expect(done).toMatchObject({ status: 'Completed', progress: 100, chargedFraction: 0.2 });

    exec.mockResolvedValueOnce(fail()).mockResolvedValueOnce(ok('TIMEOUT|1700000000|1700000010|1700000610|600|10\n'));
    const timeout = await adapter.getStatus('4243');
    expect(timeout).toMatchObject({ status: 'Failed', chargedFraction: 1 });
    expect(timeout!.failureReason).toMatch(/TIMEOUT/);
  });

  it('returns null for unknown jobs and rejects non-numeric ids without running a command', async () => {
    exec.mockResolvedValueOnce(fail()).mockResolvedValueOnce(fail('')); // squeue + sacct both miss
    expect(await adapter.getStatus('999')).toBeNull();
    exec.mockClear();
    expect(await adapter.getStatus('1; reboot')).toBeNull();
    expect(exec).not.toHaveBeenCalled();
  });

  it('cancels with scancel and charges the elapsed fraction', async () => {
    exec
      .mockResolvedValueOnce(ok('RUNNING|1700000000|1700000010|00:05:00|00:10:00|uuid-1\n')) // before
      .mockResolvedValueOnce(ok('')); // scancel
    const info = await adapter.cancel('4242');
    expect(exec.mock.calls[1][0]).toBe('scancel 4242');
    expect(info).toMatchObject({ status: 'Cancelled', chargedFraction: 0.5, progress: 50 });
  });

  it('does not cancel a job that already finished', async () => {
    exec.mockResolvedValueOnce(fail()).mockResolvedValueOnce(ok('COMPLETED|1700000000|1700000010|1700000130|120|10\n'));
    await expect(adapter.cancel('4242')).rejects.toThrow(/terminal state/);
  });

  it('reports cluster availability from scontrol and squeue', async () => {
    exec
      .mockResolvedValueOnce(ok('NodeName=n1 CPUTot=64 CPUAlloc=16 RealMemory=262144 AllocMem=65536 Gres=gpu:4 GresUsed=gpu:1 State=MIXED\n'))
      .mockResolvedValueOnce(ok('RUNNING\nRUNNING\nPENDING\n'));
    const a = await adapter.getAvailability();
    expect(a).toMatchObject({
      cpu: { available: 48, total: 64 },
      gpu: { available: 3, total: 4 },
      ramGb: { available: 192, total: 256 },
      scheduler: 'Slurm',
      runningJobs: 2,
      queuedJobs: 1,
    });
  });
});
