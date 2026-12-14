import { BadRequestException, HttpException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { JobsService, calculateEstimatedCredits } from '../src/jobs/jobs.service';
import { MockSchedulerAdapter } from '../src/scheduler/mock-scheduler.adapter';
import { PrismaService } from '../src/prisma/prisma.service';
import { WalletService } from '../src/wallet/wallet.service';

describe('JobsService (UNICOM-22 & UNICOM-23)', () => {
  let jobsService: JobsService;
  let prisma: PrismaService;
  let scheduler: MockSchedulerAdapter;
  let wallet: WalletService;
  let userId: string;
  const createdUserIds: string[] = [];

  const uniqueEmail = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}@test.edu`;

  const dto = (over: Record<string, unknown> = {}) => ({
    name: 'Job',
    workload: 'Data processing' as const,
    cpu: 2,
    gpu: 0,
    ramGb: 4,
    runtimeMinutes: 10,
    description: 'Test',
    ...over,
  });

  beforeEach(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    scheduler = new MockSchedulerAdapter();
    scheduler.clear();
    wallet = new WalletService(prisma);
    jobsService = new JobsService(prisma, scheduler, wallet);
    const user = await prisma.user.create({
      data: { email: uniqueEmail('u'), passwordHash: 'x', name: 'U', institution: 'Uni' },
    });
    userId = user.id;
    createdUserIds.push(user.id);
    await wallet.grant(userId, 250, 'STARTER');
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    delete process.env.SIMULATION_CLUSTER_GPU;
    // Users cascade to their jobs and credit grants, so each test starts from a clean slate.
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds.splice(0) } } });
    await prisma.onModuleDestroy();
  });

  describe('Credit Estimation Formula', () => {
    it('should calculate credits correctly: (cpu*0.5 + gpu*8.0 + ram*0.05) * hours', () => {
      expect(calculateEstimatedCredits(4, 0, 8, 60)).toBe(2.4);
      expect(calculateEstimatedCredits(8, 2, 32, 120)).toBe(43.2);
    });
  });

  describe('Submit Validated HPC Jobs (UNICOM-22)', () => {
    it('should submit a valid job and persist platform ID, scheduler ID and owner', async () => {
      const job = await jobsService.createJob(userId, {
        ...dto({ name: 'AI Model Fine-tuning', workload: 'Machine learning', cpu: 16, gpu: 2, ramGb: 64, runtimeMinutes: 120 }),
        simulateFailure: false,
      });
      expect(job.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
      expect(job.schedulerJobId).toMatch(/^slurm-\d+$/);
      expect(job.status).toBe('Pending');
      expect(job.estimatedCredits).toBeGreaterThan(0);
      expect(job.progress).toBe(0);
      expect((await prisma.job.findUnique({ where: { id: job.id } })).userId).toBe(userId);
    });

    it('should reject blank job name', async () => {
      await expect(jobsService.createJob(userId, dto({ name: '   ' }) as any)).rejects.toThrow(BadRequestException);
    });

    it('should reject when credits are insufficient (402) and create nothing', async () => {
      await expect(
        jobsService.createJob(userId, dto({ cpu: 64, gpu: 4, ramGb: 256, runtimeMinutes: 1440 }) as any)
      ).rejects.toMatchObject({ status: 402 });
      expect(await prisma.job.count({ where: { userId } })).toBe(0);
    });

    it('rejects a request larger than the whole cluster (422) and creates nothing', async () => {
      process.env.SIMULATION_CLUSTER_GPU = '2';
      await expect(jobsService.createJob(userId, dto({ gpu: 4 }) as any)).rejects.toMatchObject({
        status: 422,
        message: expect.stringMatching(/GPUs: requested 4, but the cluster has 2 in total/),
      });
      expect(await prisma.job.count({ where: { userId } })).toBe(0);
    });

    it('rejects with 503 when the cluster reports it is unavailable', async () => {
      const availability = await scheduler.getAvailability();
      jest.spyOn(scheduler, 'getAvailability').mockResolvedValueOnce({ ...availability, cluster: 'Unavailable' });
      await expect(jobsService.createJob(userId, dto() as any)).rejects.toThrow(ServiceUnavailableException);
    });

    it('rejects with 503 when the scheduler cannot be reached', async () => {
      jest.spyOn(scheduler, 'getAvailability').mockRejectedValueOnce(new Error('ssh down'));
      await expect(jobsService.createJob(userId, dto() as any)).rejects.toThrow(ServiceUnavailableException);
      expect(await prisma.job.count({ where: { userId } })).toBe(0);
    });

    it('turns a scheduler submit error into a 503 without leaking scheduler output', async () => {
      jest.spyOn(scheduler, 'submit').mockRejectedValueOnce(new Error('sbatch: error: invalid partition specified: secret'));
      const err = await jobsService.createJob(userId, dto() as any).catch((e) => e);
      expect(err).toBeInstanceOf(ServiceUnavailableException);
      expect(err.message).not.toMatch(/sbatch|partition/);
      expect(await prisma.job.count({ where: { userId } })).toBe(0);
      expect((await wallet.getBalance(userId)).available).toBe(250);
    });
  });

  describe('Track Job States and Results (UNICOM-23)', () => {
    it('lists only the caller\'s jobs, newest first', async () => {
      const other = await prisma.user.create({ data: { email: uniqueEmail('o'), passwordHash: 'x', name: 'O', institution: 'U' } });
      createdUserIds.push(other.id);
      await wallet.grant(other.id, 250, 'STARTER');
      await jobsService.createJob(userId, dto({ name: 'Job 1' }) as any);
      await jobsService.createJob(userId, dto({ name: 'Job 2' }) as any);
      await jobsService.createJob(other.id, dto({ name: 'Other' }) as any);

      const list = await jobsService.findAll(userId);
      expect(list.map((j) => j.name)).toEqual(['Job 2', 'Job 1']);
    });

    it('throws NotFoundException for unknown ids and for other users\' jobs', async () => {
      await expect(jobsService.findById(userId, 'non-existent-uuid')).rejects.toThrow(NotFoundException);
      const created = await jobsService.createJob(userId, dto() as any);
      await expect(jobsService.findById('someone-else', created.id)).rejects.toThrow(NotFoundException);
    });

    it('cancels a pending job with 0 charged credits and rejects a second cancel', async () => {
      const created = await jobsService.createJob(userId, dto() as any);
      const cancelled = await jobsService.cancelJob(userId, created.id);
      expect(cancelled.status).toBe('Cancelled');
      expect(cancelled.chargedCredits).toBe(0);
      await expect(jobsService.cancelJob(userId, created.id)).rejects.toThrow(BadRequestException);
    });

    it('charges Completed jobs fully and Failed jobs 50% (mock scheduler) and updates the wallet', async () => {
      const ok = await jobsService.createJob(userId, dto() as any);
      const bad = await jobsService.createJob(userId, dto({ simulateFailure: true }) as any);
      const future = new Date(Date.now() + 120_000);
      scheduler.advanceSimulation(new Date(Date.now() + 9_000)); // start both
      scheduler.advanceSimulation(future); // finish both

      const done = await jobsService.findById(userId, ok.id);
      const failed = await jobsService.findById(userId, bad.id);
      expect(done.status).toBe('Completed');
      expect(done.chargedCredits).toBe(done.estimatedCredits);
      expect(failed.status).toBe('Failed');
      expect(failed.chargedCredits).toBeCloseTo(failed.estimatedCredits / 2, 2);

      const balance = await wallet.getBalance(userId);
      expect(balance.reserved).toBe(0);
      expect(balance.consumed).toBeCloseTo(done.chargedCredits + failed.chargedCredits, 2);
      expect(balance.available).toBeCloseTo(250 - balance.consumed, 2);
    });

    it('fails a job the scheduler lost (e.g. restart) and releases its credits', async () => {
      const created = await jobsService.createJob(userId, dto() as any);
      scheduler.clear(); // simulate scheduler restart
      const job = await jobsService.findById(userId, created.id);
      expect(job.status).toBe('Failed');
      expect(job.chargedCredits).toBe(0);
      expect(job.failureReason).toMatch(/lost track/);
      expect((await wallet.getBalance(userId)).available).toBe(250);
    });

    it('keeps the last known state when the scheduler errors', async () => {
      const created = await jobsService.createJob(userId, dto() as any);
      jest.spyOn(scheduler, 'getStatus').mockRejectedValueOnce(new Error('ssh down'));
      expect((await jobsService.findById(userId, created.id)).status).toBe('Pending');
    });
  });
});
