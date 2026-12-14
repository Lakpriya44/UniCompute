import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { createTestApp, registerUser } from './helpers/create-app';

/**
 * UNICOM-20 acceptance: the access token is checked on every protected route.
 * Malformed, expired, tampered and wrongly signed tokens all get 401.
 */
describe('Access token validation (e2e)', () => {
  let app: INestApplication;
  let user: Awaited<ReturnType<typeof registerUser>>;
  const jwt = new JwtService();
  const secret = () => process.env.JWT_SECRET as string;
  const me = (authorization?: string) => {
    const req = request(app.getHttpServer()).get('/api/v1/users/me');
    return authorization === undefined ? req : req.set('Authorization', authorization);
  };
  const claims = () => ({ sub: user.user.id, role: user.user.role, email: user.email });
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');

  beforeAll(async () => {
    app = await createTestApp();
    user = await registerUser(app);
  });
  afterAll(async () => {
    await app.close();
  });

  it('accepts a valid token (control)', async () => {
    const res = await me(`Bearer ${user.token}`).expect(200);
    expect(res.body.email).toBe(user.email);
  });

  it('accepts a freshly signed token with the right secret (control for the forged tokens below)', async () => {
    const token = await jwt.signAsync(claims(), { secret: secret(), expiresIn: 60 });
    await me(`Bearer ${token}`).expect(200);
  });

  describe('malformed tokens get 401', () => {
    // Functions, because the user's token only exists after beforeAll runs.
    it.each<[string, () => string | undefined]>([
      ['no Authorization header', () => undefined],
      ['empty bearer', () => 'Bearer '],
      ['random string', () => 'Bearer not-a-token'],
      ['garbage segments', () => 'Bearer aaa.bbb.ccc'],
      ['only two segments', () => `Bearer ${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: 'x' })}`],
      ['truncated signature', () => `Bearer ${user.token.slice(0, -6)}`],
      ['wrong scheme', () => `Basic ${user.token}`],
      ['token without scheme', () => user.token],
    ])('%s', async (_label, header) => {
      const res = await me(header()).expect(401);
      expect(JSON.stringify(res.body)).not.toMatch(/stack|secret/i);
    });
  });

  it('rejects an expired access token with 401', async () => {
    const now = Math.floor(Date.now() / 1000);
    const expired = await jwt.signAsync({ ...claims(), iat: now - 3600, exp: now - 5 }, { secret: secret() });
    const res = await me(`Bearer ${expired}`).expect(401);
    expect(res.body.message).toMatch(/invalid or expired/i);
  });

  it('rejects a token signed with the wrong secret with 401', async () => {
    const forged = await jwt.signAsync(claims(), { secret: 'some-other-secret-some-other-secret-1234', expiresIn: 900 });
    await me(`Bearer ${forged}`).expect(401);
  });

  it('rejects a token whose payload was changed after signing (role escalation) with 401', async () => {
    const [header, , signature] = user.token.split('.');
    const tampered = `${header}.${b64({ ...claims(), role: 'ADMIN', exp: Math.floor(Date.now() / 1000) + 900 })}.${signature}`;
    await me(`Bearer ${tampered}`).expect(401);
    await request(app.getHttpServer()).get('/api/v1/admin/users').set('Authorization', `Bearer ${tampered}`).expect(401);
  });

  it('rejects an unsigned token (alg "none") with 401', async () => {
    const unsigned = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...claims(), exp: Math.floor(Date.now() / 1000) + 900 })}.`;
    await me(`Bearer ${unsigned}`).expect(401);
  });

  it('rejects a validly signed token for an account that does not exist with 401', async () => {
    const ghost = await jwt.signAsync({ sub: '00000000-0000-0000-0000-000000000000', role: 'ADMIN', email: 'ghost@test.edu' }, { secret: secret(), expiresIn: 900 });
    await me(`Bearer ${ghost}`).expect(401);
  });

  it('does not accept a refresh token as an access token', async () => {
    await me(`Bearer ${user.refreshToken}`).expect(401);
  });
});
