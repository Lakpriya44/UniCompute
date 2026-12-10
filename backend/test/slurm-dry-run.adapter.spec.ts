import { MockSchedulerAdapter } from '../src/scheduler/mock-scheduler.adapter';
import { SlurmDryRunAdapter } from '../src/scheduler/slurm-dry-run.adapter';
import { buildSlurmScript, formatWallTime } from '../src/scheduler/slurm-script';

const slurmCfg = {
  port: 22,
  gpuGres: 'gpu',
  gpuPartition: 'gpu',
  partition: 'cpu',
  wrapCommand: 'hostname && sleep 30',
};

const submission = (over: Partial<Record<string, unknown>> = {}) => ({
  jobId: '11111111-2222-3333-4444-555555555555',
  name: 'ResNet training run',
  workload: 'Machine learning',
  cpu: 8,
  gpu: 2,
  ramGb: 32,
  runtimeMinutes: 90,
  simulateFailure: false,
  ...over,
});

describe('Slurm batch script', () => {
  it('formats wall time as HH:MM:SS', () => {
    expect(formatWallTime(90)).toBe('01:30:00');
    expect(formatWallTime(1440)).toBe('24:00:00');
    expect(formatWallTime(5)).toBe('00:05:00');
  });

  it('maps the requested resources to #SBATCH directives', () => {
    const script = buildSlurmScript(submission() as any, slurmCfg as any);
    expect(script.startsWith('#!/bin/bash\n')).toBe(true);
    expect(script.includes('#SBATCH --job-name=ResNet_training_run')).toBe(true);
    expect(script.includes('#SBATCH --cpus-per-task=8')).toBe(true);
    expect(script.includes('#SBATCH --mem=32G')).toBe(true);
    expect(script.includes('#SBATCH --time=01:30:00')).toBe(true);
    expect(script.includes('#SBATCH --gres=gpu:2')).toBe(true);
    expect(script.includes('#SBATCH --partition=gpu')).toBe(true);
    expect(script.includes('#SBATCH --comment=11111111-2222-3333-4444-555555555555')).toBe(true);
    expect(script.includes('hostname && sleep 30')).toBe(true);
  });

  it('omits --gres and uses the CPU partition when no GPU is requested', () => {
    const script = buildSlurmScript(submission({ gpu: 0 }) as any, slurmCfg as any);
    expect(script.includes('--gres')).toBe(false);
    expect(script.includes('#SBATCH --partition=cpu')).toBe(true);
  });
});

describe('SlurmDryRunAdapter', () => {
  let adapter: SlurmDryRunAdapter;
  beforeEach(() => {
    adapter = new SlurmDryRunAdapter(new MockSchedulerAdapter());
  });

  it('records the script upload, sbatch and the first queue check on submit', async () => {
    const info = await adapter.submit(submission() as any);
    const log = adapter.getCommandLog(info.schedulerJobId);
    expect(log.mode).toBe('dry-run');
    expect(log.slurmJobId).toMatch(/^\d+$/);
    expect(log.commands.map((c) => c.command.split(' ')[0])).toEqual(['mkdir', 'sbatch', 'squeue']);
    expect(log.commands[1].output).toBe(log.slurmJobId);
    expect(log.commands[2].output.startsWith('PENDING|')).toBe(true);
    expect(log.script.includes('#SBATCH --gres=gpu:2')).toBe(true);
  });

  it('records squeue when the job starts and sacct when it completes', async () => {
    const info = await adapter.submit(submission() as any);
    adapter.advanceSimulation(new Date(Date.now() + 9_000));
    await adapter.getStatus(info.schedulerJobId);
    adapter.advanceSimulation(new Date(Date.now() + 120_000));
    const done = await adapter.getStatus(info.schedulerJobId);
    expect(done.status).toBe('Completed');

    const outputs = adapter.getCommandLog(info.schedulerJobId).commands.map((c) => c.output);
    expect(outputs.some((o) => o.startsWith('RUNNING|'))).toBe(true);
    expect(outputs[outputs.length - 1].startsWith('COMPLETED|')).toBe(true);
  });

  it('records scancel and a CANCELLED accounting line on cancel', async () => {
    const info = await adapter.submit(submission() as any);
    await adapter.cancel(info.schedulerJobId);
    const commands = adapter.getCommandLog(info.schedulerJobId).commands;
    expect(commands[commands.length - 2].command).toBe(`scancel ${info.schedulerJobId.replace('slurm-', '')}`);
    expect(commands[commands.length - 1].output.startsWith('CANCELLED|')).toBe(true);
  });

  it('returns null for jobs it never saw', () => {
    expect(adapter.getCommandLog('slurm-999')).toBe(null);
  });
});
