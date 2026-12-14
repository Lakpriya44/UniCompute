import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { UsersService } from '../src/users/users.service';
import { createTestApp, registerUser, validJob } from './helpers/create-app';

describe('UniCompute REST API E2E: jobs, credits, ownership', () => {
  let app: INestApplication;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET /resources/availability returns cluster availability (authenticated)', async () => {
    const u = await registerUser(app);
    const res = await api().get('/api/v1/resources/availability').set(u.auth).expect(200);
    expect(res.body.cpu).toHaveProperty('available');
    expect(res.body.cpu).toHaveProperty('total');
    expect(res.body).toHaveProperty('gpu');
    expect(res.body).toHaveProperty('ramGb');
    expect(res.body.cluster).toBe('Operational');
    expect(res.body.scheduler).toBe('Mock Slurm');
  });

  describe('POST /jobs validation', () => {
    it('submits a valid job and reserves credits', async () => {
      const u = await registerUser(app);
      const payload = validJob();
      const res = await api().post('/api/v1/jobs').set(u.auth).send(payload).expect(201);
      expect(res.body.id).toBeDefined();
      expect(res.body.schedulerJobId).toBeDefined();
      expect(res.body.name).toBe(payload.name);
      expect(res.body.status).toBe('Pending');
      expect(res.body.estimatedCredits).toBeGreaterThan(0);
      expect(res.body.progress).toBe(0);
      expect(res.body.userId).toBeUndefined();

      const wallet = await api().get('/api/v1/wallet').set(u.auth).expect(200);
      expect(wallet.body.credits.reserved).toBe(res.body.estimatedCredits);
      expect(wallet.body.credits.available).toBeCloseTo(250 - res.body.estimatedCredits, 2);
    });

    it('rejects CPU above 64', async () => {
      const u = await registerUser(app);
      const res = await api().post('/api/v1/jobs').set(u.auth).send(validJob({ cpu: 128 })).expect(400);
      expect(res.body.message).toEqual(expect.arrayContaining([expect.stringContaining('CPU cores cannot exceed 64')]));
    });

    it('rejects an unknown workload type', async () => {
      const u = await registerUser(app);
      const res = await api().post('/api/v1/jobs').set(u.auth).send(validJob({ workload: 'Unknown Workload Type' })).expect(400);
      expect(res.body.message).toEqual(expect.arrayContaining([expect.stringContaining('Workload must be one of')]));
    });

    it('rejects unexpected fields (forbidNonWhitelisted), including userId spoofing', async () => {
      const u = await registerUser(app);
      await api().post('/api/v1/jobs').set(u.auth).send(validJob({ hackerField: 'x' })).expect(400);
      await api().post('/api/v1/jobs').set(u.auth).send(validJob({ userId: 'someone-else' })).expect(400);
    });
  });

  describe('credit enforcement', () => {
    it('returns 402 when the job costs more than the available balance', async () => {
      const u = await registerUser(app);
      const res = await api()
        .post('/api/v1/jobs')
        .set(u.auth)
        .send(validJob({ cpu: 64, gpu: 4, ramGb: 256, runtimeMinutes: 1440 }))
        .expect(402);
      expect(res.body.message).toMatch(/Insufficient credits/);
    });

    it('lets only one of two parallel submissions spend the same credits', async () => {
      const u = await registerUser(app);
      const big = validJob({ cpu: 64, gpu: 4, ramGb: 256, runtimeMinutes: 120 }); // 153.60 credits each
      const results = await Promise.all([
        api().post('/api/v1/jobs').set(u.auth).send(big),
        api().post('/api/v1/jobs').set(u.auth).send(big),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 402]);
    });

    it('releases the reservation when a pending job is cancelled', async () => {
      const u = await registerUser(app);
      const job = await api().post('/api/v1/jobs').set(u.auth).send(validJob()).expect(201);
      const cancelled = await api().post(`/api/v1/jobs/${job.body.id}/cancel`).set(u.auth).expect(200);
      expect(cancelled.body.status).toBe('Cancelled');
      expect(cancelled.body.chargedCredits).toBe(0);
      const wallet = await api().get('/api/v1/wallet').set(u.auth).expect(200);
      expect(wallet.body.credits.available).toBe(250);
      expect(wallet.body.credits.reserved).toBe(0);
    });
  });

  describe('tracking and cancellation lifecycle', () => {
    it('creates, retrieves, lists and cancels; rejects double cancel', async () => {
      const u = await registerUser(app);
      const created = await api().post('/api/v1/jobs').set(u.auth).send(validJob({ name: 'Job to Track', gpu: 0 })).expect(201);
      const id = created.body.id;

      const got = await api().get(`/api/v1/jobs/${id}`).set(u.auth).expect(200);
      expect(got.body.name).toBe('Job to Track');

      const list = await api().get('/api/v1/jobs').set(u.auth).expect(200);
      expect(list.body).toHaveLength(1);

      await api().post(`/api/v1/jobs/${id}/cancel`).set(u.auth).expect(200);
      const again = await api().post(`/api/v1/jobs/${id}/cancel`).set(u.auth).expect(400);
      expect(again.body.message).toContain('Cannot cancel a job in terminal status');
    });

    it('returns 404 for a non-existent job id', async () => {
      const u = await registerUser(app);
      await api().get('/api/v1/jobs/00000000-0000-0000-0000-000000000000').set(u.auth).expect(404);
    });
  });

  describe('logs and result references', () => {
    it('reports that the mock scheduler has no real output, for the owner only', async () => {
      const u = await registerUser(app);
      const job = await api().post('/api/v1/jobs').set(u.auth).send(validJob()).expect(201);
      const res = await api().get(`/api/v1/jobs/${job.body.id}/results`).set(u.auth).expect(200);
      expect(res.body).toEqual({
        jobId: job.body.id,
        status: 'Pending',
        available: false,
        message: expect.stringMatching(/mock scheduler/i),
        references: [],
      });
    });

    it('requires authentication', async () => {
      await api().get('/api/v1/jobs/any-id/results').expect(401);
    });
  });

  describe('ownership', () => {
    it("users cannot see, read or cancel each other's jobs", async () => {
      const alice = await registerUser(app);
      const bob = await registerUser(app);
      const job = await api().post('/api/v1/jobs').set(alice.auth).send(validJob()).expect(201);

      await api().get(`/api/v1/jobs/${job.body.id}`).set(bob.auth).expect(404);
      await api().post(`/api/v1/jobs/${job.body.id}/cancel`).set(bob.auth).expect(404);
      await api().get(`/api/v1/jobs/${job.body.id}/results`).set(bob.auth).expect(404);
      const bobList = await api().get('/api/v1/jobs').set(bob.auth).expect(200);
      expect(bobList.body).toHaveLength(0);
      const bobWallet = await api().get('/api/v1/wallet').set(bob.auth).expect(200);
      expect(bobWallet.body.credits.reserved).toBe(0);
    });

    it('admins can list every job', async () => {
      // Self-registration never grants ADMIN (UNICOM-98), so promote directly.
      const admin = await registerUser(app);
      await app.get(UsersService).setRole(admin.user.id, 'ADMIN');
      const alice = await registerUser(app);
      await api().post('/api/v1/jobs').set(alice.auth).send(validJob()).expect(201);
      const all = await api().get('/api/v1/admin/jobs').set(admin.auth).expect(200);
      expect(all.body.some((j: any) => j.userId === alice.user.id)).toBe(true);
    });
  });
});
