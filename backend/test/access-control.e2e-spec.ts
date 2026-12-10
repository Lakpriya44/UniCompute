import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { createTestApp, registerUser, validJob } from './helpers/create-app';

/**
 * UNICOM-97: access-control rules for Sprint 2.
 *
 *  - No token / bad token          -> 401 on every protected route
 *  - Another user's job            -> 404 (same as a job that does not exist, so ids are not leaked)
 *  - RESEARCHER on admin routes    -> 403
 *  - ADMIN on admin routes         -> 200 / 201
 *
 * The admin account is created through ADMIN_EMAILS (set in test/setup-env.js).
 * When UNICOM-98 replaces this with a create-admin script, update registerAdmin() only.
 */
const ADMIN_EMAIL = 'admin@test.edu';
const MISSING_ID = '00000000-0000-0000-0000-000000000000';

describe('Access control: authentication, ownership and roles (UNICOM-97)', () => {
  let app: INestApplication;
  const api = () => request(app.getHttpServer());

  // One admin per test app: registered the first time, reused afterwards.
  let adminAccount: Awaited<ReturnType<typeof registerUser>> | undefined;
  const registerAdmin = async () => {
    if (!adminAccount) {
      adminAccount = await registerUser(app, { email: ADMIN_EMAIL });
      expect(adminAccount.user.role).toBe('ADMIN');
    }
    return adminAccount;
  };

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  // ---------------------------------------------------------------- 401
  describe('401 without a valid token', () => {
    const protectedRoutes: Array<[string, string]> = [
      ['get', '/api/v1/users/me'],
      ['get', '/api/v1/jobs'],
      ['post', '/api/v1/jobs'],
      ['get', `/api/v1/jobs/${MISSING_ID}`],
      ['get', `/api/v1/jobs/${MISSING_ID}/slurm`],
      ['post', `/api/v1/jobs/${MISSING_ID}/cancel`],
      ['get', '/api/v1/wallet'],
      ['get', '/api/v1/resources/availability'],
      ['get', '/api/v1/admin/users'],
      ['get', '/api/v1/admin/jobs'],
      ['post', `/api/v1/admin/users/${MISSING_ID}/grants`],
      ['patch', `/api/v1/admin/users/${MISSING_ID}/role`],
    ];

    it.each(protectedRoutes)('%s %s returns 401 with no token', async (method, url) => {
      await (api() as any)[method](url).expect(401);
    });

    it.each(protectedRoutes)('%s %s returns 401 with a malformed token', async (method, url) => {
      await (api() as any)[method](url).set('Authorization', 'Bearer not-a-real-token').expect(401);
    });

    it('public health check still works without a token', async () => {
      await api().get('/api/v1/health').expect(200);
    });
  });

  // ---------------------------------------------------------------- 404 ownership
  describe("404 for another user's job", () => {
    it("cannot read, view Slurm activity of, or cancel another user's job", async () => {
      const alice = await registerUser(app);
      const bob = await registerUser(app);
      const job = await api().post('/api/v1/jobs').set(alice.auth).send(validJob()).expect(201);
      const id = job.body.id;

      await api().get(`/api/v1/jobs/${id}`).set(bob.auth).expect(404);
      await api().get(`/api/v1/jobs/${id}/slurm`).set(bob.auth).expect(404);
      await api().post(`/api/v1/jobs/${id}/cancel`).set(bob.auth).expect(404);

      // Bob's attempt changed nothing: the job is still Alice's and still active.
      const stillThere = await api().get(`/api/v1/jobs/${id}`).set(alice.auth).expect(200);
      expect(stillThere.body.status).not.toBe('Cancelled');
      await api().get(`/api/v1/jobs/${id}/slurm`).set(alice.auth).expect(200);
    });

    it("does not list another user's jobs", async () => {
      const alice = await registerUser(app);
      const bob = await registerUser(app);
      await api().post('/api/v1/jobs').set(alice.auth).send(validJob()).expect(201);

      const bobJobs = await api().get('/api/v1/jobs').set(bob.auth).expect(200);
      expect(bobJobs.body).toHaveLength(0);
    });

    it('answers the same way for a foreign job and a job that does not exist', async () => {
      const alice = await registerUser(app);
      const bob = await registerUser(app);
      const job = await api().post('/api/v1/jobs').set(alice.auth).send(validJob()).expect(201);

      const foreign = await api().get(`/api/v1/jobs/${job.body.id}`).set(bob.auth);
      const missing = await api().get(`/api/v1/jobs/${MISSING_ID}`).set(bob.auth);
      expect(foreign.status).toBe(404);
      expect(missing.status).toBe(404);
    });

    it('an admin also gets 404 on the researcher job routes for a job that is not theirs', async () => {
      // Admins see all jobs through /admin/jobs, not through the personal /jobs routes.
      const alice = await registerUser(app);
      const admin = await registerAdmin();
      const job = await api().post('/api/v1/jobs').set(alice.auth).send(validJob()).expect(201);

      await api().get(`/api/v1/jobs/${job.body.id}`).set(admin.auth).expect(404);
      await api().post(`/api/v1/jobs/${job.body.id}/cancel`).set(admin.auth).expect(404);
    });
  });

  // ---------------------------------------------------------------- 403 / 200 roles
  describe('admin routes', () => {
    it('RESEARCHER gets 403 on every admin route', async () => {
      const researcher = await registerUser(app);
      const other = await registerUser(app);
      expect(researcher.user.role).toBe('RESEARCHER');

      await api().get('/api/v1/admin/users').set(researcher.auth).expect(403);
      await api().get('/api/v1/admin/jobs').set(researcher.auth).expect(403);
      await api().post(`/api/v1/admin/users/${other.user.id}/grants`).set(researcher.auth).send({ amount: 50 }).expect(403);
      await api().patch(`/api/v1/admin/users/${other.user.id}/role`).set(researcher.auth).send({ role: 'ADMIN' }).expect(403);
    });

    it('RESEARCHER cannot promote themselves or grant themselves credits', async () => {
      const researcher = await registerUser(app);

      await api().patch(`/api/v1/admin/users/${researcher.user.id}/role`).set(researcher.auth).send({ role: 'ADMIN' }).expect(403);
      await api().post(`/api/v1/admin/users/${researcher.user.id}/grants`).set(researcher.auth).send({ amount: 1000 }).expect(403);

      const me = await api().get('/api/v1/users/me').set(researcher.auth).expect(200);
      expect(me.body.role).toBe('RESEARCHER');
      const wallet = await api().get('/api/v1/wallet').set(researcher.auth).expect(200);
      expect(wallet.body.credits.available).toBe(250);
    });

    it('RESEARCHER cannot register as ADMIN by sending a role field', async () => {
      const res = await api()
        .post('/api/v1/auth/register')
        .send({
          name: 'Sneaky',
          email: `sneaky-${Date.now()}@test.edu`,
          institution: 'Test University',
          password: 'correct-horse-battery',
          role: 'ADMIN',
        });
      // Either the extra field is rejected (400) or ignored; it must never create an ADMIN.
      if (res.status === 201) expect(res.body.user.role).toBe('RESEARCHER');
      else expect(res.status).toBe(400);
    });

    it('ADMIN gets 200 on admin routes and sees every user and job', async () => {
      const alice = await registerUser(app);
      const admin = await registerAdmin();
      await api().post('/api/v1/jobs').set(alice.auth).send(validJob()).expect(201);

      const users = await api().get('/api/v1/admin/users').set(admin.auth).expect(200);
      expect(users.body.some((u: any) => u.id === alice.user.id)).toBe(true);

      const jobs = await api().get('/api/v1/admin/jobs').set(admin.auth).expect(200);
      expect(jobs.body.some((j: any) => j.userId === alice.user.id)).toBe(true);

      await api().post(`/api/v1/admin/users/${alice.user.id}/grants`).set(admin.auth).send({ amount: 10 }).expect(201);
      const promoted = await api().patch(`/api/v1/admin/users/${alice.user.id}/role`).set(admin.auth).send({ role: 'ADMIN' }).expect(200);
      expect(promoted.body.role).toBe('ADMIN');
    });

    it('ADMIN gets 404 when granting credits to a user that does not exist', async () => {
      const admin = await registerAdmin();
      await api().post(`/api/v1/admin/users/${MISSING_ID}/grants`).set(admin.auth).send({ amount: 10 }).expect(404);
    });
  });
});
