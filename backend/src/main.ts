import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { getConfig } from './config/config';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const cfg = getConfig(); // fails fast on unsafe production config
  if (cfg.nodeEnv !== 'production' && !process.env.JWT_SECRET) {
    logger.warn('JWT_SECRET is not set: using an insecure development secret.');
  }

  // rawBody is required to verify Stripe webhook signatures.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.use(helmet());
  if (process.env.TRUST_PROXY === 'true') (app.getHttpAdapter().getInstance() as any).set('trust proxy', 1);
  configureApp(app);

  const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:3000';
  app.enableCors({
    origin: corsOrigin.split(','),
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
  });
  app.enableShutdownHooks();

  const port = parseInt(process.env.PORT || '4000', 10);
  await app.listen(port, '0.0.0.0');

  logger.log(`UniCompute Backend running on http://0.0.0.0:${port}/${process.env.API_PREFIX || 'api/v1'}`);
  logger.log(`CORS allowed origins: ${corsOrigin} | scheduler: ${cfg.schedulerMode}`);
}

bootstrap();
