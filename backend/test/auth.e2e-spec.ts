import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { createTestApp, registerUser } from './helpers/create-app';

describe('Auth, users and roles (e2e)', () => {
  let app: INestApplication;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('GET /health is public', async () => {
    const res = await api().get('/api/v1/health').expect(200);
    expect(res.body.status).toBe('ok');
  });

  it('rejects unauthenticated access to protected routes', async () => {
    await api().get('/api/v1/jobs').expect(401);
    await api().get('/api/v1/wallet').expect(401);
    await api().get('/api/v1/resources/availability').expect(401);
    await api().get('/api/v1/jobs').set('Authorization', 'Bearer not-a-token').expect(401);
  });

  it('registers a user, grants starter credits and never returns the password hash', async () => {
    const u = await registerUser(app);
    expect(u.user.role).toBe('RESEARCHER');
    expect(JSON.stringify(u.user)).not.toMatch(/password/i);

    const wallet = await api().get('/api/v1/wallet').set(u.auth).expect(200);
    expect(wallet.body.credits.available).toBe(250);
    expect(wallet.body.grants).toHaveLength(1);
    expect(wallet.body.grants[0].kind).toBe('Starter credits');
  });

  it('validates registration input and rejects duplicate emails (case-insensitive)', async () => {
    const u = await registerUser(app);
    await api().post('/api/v1/auth/register').send({ name: 'A', email: 'not-an-email', institution: 'X', password: 'longenough' }).expect(400);
    await api().post('/api/v1/auth/register').send({ name: 'A', email: 'a@b.edu', institution: 'X', password: 'short' }).expect(400);
    await api().post('/api/v1/auth/register').send({ name: 'A', email: 'a@b.edu', institution: 'X', password: 'longenough', role: 'ADMIN' }).expect(400); // unknown field
    await api()
      .post('/api/v1/auth/register')
      .send({ name: 'Dup', email: u.email.toUpperCase(), institution: 'X', password: 'longenough' })
      .expect(409);
  });

  it('logs in with the right password only', async () => {
    const u = await registerUser(app);
    const ok = await api().post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(200);
    expect(ok.body.accessToken).toBeDefined();
    await api().post('/api/v1/auth/login').send({ email: u.email, password: 'wrong-password' }).expect(401);
    await api().post('/api/v1/auth/login').send({ email: 'nobody@test.edu', password: 'whatever123' }).expect(401);
  });

  it('GET/PATCH /users/me', async () => {
    const u = await registerUser(app);
    const me = await api().get('/api/v1/users/me').set(u.auth).expect(200);
    expect(me.body.email).toBe(u.email);
    const patched = await api().patch('/api/v1/users/me').set(u.auth).send({ name: '  New Name  ' }).expect(200);
    expect(patched.body.name).toBe('New Name');
    await api().patch('/api/v1/users/me').set(u.auth).send({ name: '   ' }).expect(400);
  });

  it('rotates refresh tokens (single use) and logout revokes them', async () => {
    const u = await registerUser(app);
    const r1 = await api().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(200);
    expect(r1.body.refreshToken).not.toBe(u.refreshToken);
    await api().post('/api/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401); // old one is dead
    await api().get('/api/v1/users/me').set({ Authorization: `Bearer ${r1.body.accessToken}` }).expect(200);

    await api().post('/api/v1/auth/logout').send({ refreshToken: r1.body.refreshToken }).expect(204);
    await api().post('/api/v1/auth/refresh').send({ refreshToken: r1.body.refreshToken }).expect(401);
  });

  describe('roles', () => {
    it('researchers get 403 on admin routes', async () => {
      const u = await registerUser(app);
      await api().get('/api/v1/admin/users').set(u.auth).expect(403);
      await api().get('/api/v1/admin/jobs').set(u.auth).expect(403);
    });

    it('configured admin e-mails become ADMIN and can manage users and credits', async () => {
      const admin = await registerUser(app, { email: 'admin@test.edu' });
      expect(admin.user.role).toBe('ADMIN');
      const target = await registerUser(app);

      const users = await api().get('/api/v1/admin/users').set(admin.auth).expect(200);
      expect(users.body.length).toBeGreaterThanOrEqual(2);
      expect(users.body[0].credits).toBeDefined();

      const granted = await api()
        .post(`/api/v1/admin/users/${target.user.id}/grants`)
        .set(admin.auth)
        .send({ amount: 50, note: 'Workshop' })
        .expect(201);
      expect(granted.body.available).toBe(300);

      await api().post(`/api/v1/admin/users/${target.user.id}/grants`).set(admin.auth).send({ amount: -5 }).expect(400);
      await api().patch(`/api/v1/admin/users/${admin.user.id}/role`).set(admin.auth).send({ role: 'RESEARCHER' }).expect(400);
      const promoted = await api().patch(`/api/v1/admin/users/${target.user.id}/role`).set(admin.auth).send({ role: 'ADMIN' }).expect(200);
      expect(promoted.body.role).toBe('ADMIN');
    });
  });
});
