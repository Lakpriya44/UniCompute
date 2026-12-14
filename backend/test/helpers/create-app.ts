import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ rawBody: true });
  configureApp(app, 'api/v1');
  await app.init();
  return app;
}

let counter = 0;
export async function registerUser(app: INestApplication, overrides: Record<string, string> = {}) {
  counter += 1;
  const body = {
    name: 'Test User',
    email: `user${counter}-${Date.now()}@test.edu`,
    institution: 'Test University',
    password: 'correct-horse-battery',
    ...overrides,
  };
  const res = await request(app.getHttpServer()).post('/api/v1/auth/register').send(body).expect(201);
  return {
    email: body.email as string,
    password: body.password as string,
    token: res.body.accessToken as string,
    refreshToken: res.body.refreshToken as string,
    user: res.body.user,
    auth: { Authorization: `Bearer ${res.body.accessToken}` },
  };
}

export const validJob = (overrides: Record<string, unknown> = {}) => ({
  name: 'Genome Sequencing Pipeline',
  workload: 'Scientific simulation',
  cpu: 16,
  gpu: 1,
  ramGb: 64,
  runtimeMinutes: 120,
  description: 'Analyzing sample chromosomes',
  simulateFailure: false,
  ...overrides,
});
