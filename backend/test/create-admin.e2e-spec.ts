import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { createOrPromoteAdmin } from '../src/admin/create-admin';
import { UsersService } from '../src/users/users.service';
import { WalletService } from '../src/wallet/wallet.service';
import { createTestApp, registerUser } from './helpers/create-app';

describe('create-admin (UNICOM-98)', () => {
  let app: INestApplication;
  const api = () => request(app.getHttpServer());
  const run = (input: Parameters<typeof createOrPromoteAdmin>[2]) =>
    createOrPromoteAdmin(app.get(UsersService), app.get(WalletService), input);

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('creates a new ADMIN who can log in and use admin routes', async () => {
    const result = await run({ email: '  First.Admin@Test.edu ', name: 'First Admin', institution: 'Test University' });
    expect(result.action).toBe('created');
    expect(result.email).toBe('first.admin@test.edu');
    expect(result.generatedPassword).toHaveLength(24);

    const login = await api()
      .post('/api/v1/auth/login')
      .send({ email: 'first.admin@test.edu', password: result.generatedPassword })
      .expect(200);
    expect(login.body.user.role).toBe('ADMIN');
    await api().get('/api/v1/admin/users').set('Authorization', `Bearer ${login.body.accessToken}`).expect(200);

    const wallet = await api().get('/api/v1/wallet').set('Authorization', `Bearer ${login.body.accessToken}`).expect(200);
    expect(wallet.body.credits.available).toBe(250);
  });

  it('uses a supplied password and does not print a generated one', async () => {
    const result = await run({ email: 'second.admin@test.edu', name: 'Second', institution: 'Uni', password: 'a-long-admin-password' });
    expect(result.action).toBe('created');
    expect(result.generatedPassword).toBeUndefined();
    await api().post('/api/v1/auth/login').send({ email: 'second.admin@test.edu', password: 'a-long-admin-password' }).expect(200);
  });

  it('promotes an existing researcher without changing their password', async () => {
    const u = await registerUser(app);
    await api().get('/api/v1/admin/users').set(u.auth).expect(403);

    const result = await run({ email: u.email.toUpperCase() });
    expect(result).toEqual({ action: 'promoted', userId: u.user.id, email: u.email });

    await api().get('/api/v1/admin/users').set(u.auth).expect(200);
    await api().post('/api/v1/auth/login').send({ email: u.email, password: u.password }).expect(200);
  });

  it('is idempotent for an existing admin', async () => {
    const result = await run({ email: 'first.admin@test.edu' });
    expect(result.action).toBe('unchanged');
  });

  it('rejects bad input', async () => {
    await expect(run({ email: 'not-an-email' })).rejects.toThrow(/email/);
    await expect(run({ email: 'new@test.edu', institution: 'Uni' })).rejects.toThrow(/--name/);
    await expect(run({ email: 'new@test.edu', name: 'New' })).rejects.toThrow(/--institution/);
    await expect(run({ email: 'new@test.edu', name: 'New', institution: 'Uni', password: 'short' })).rejects.toThrow(/12 characters/);
    expect(await app.get(UsersService).findByEmail('new@test.edu')).toBeNull();
  });
});
