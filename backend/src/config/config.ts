/**
 * mock    = built-in simulator
 * dry-run = simulator for job states, plus the exact Slurm script and commands the
 *           real adapter would run (logged and served at GET /jobs/:id/slurm). No SSH.
 * slurm   = real cluster over SSH
 */
export type SchedulerMode = 'mock' | 'dry-run' | 'slurm';
const SCHEDULER_MODES: SchedulerMode[] = ['mock', 'dry-run', 'slurm'];

export interface SlurmConfig {
  host?: string;
  port: number;
  username?: string;
  privateKeyPath?: string;
  privateKey?: string;
  passphrase?: string;
  password?: string;
  hostKeyFingerprint?: string;
  partition?: string;
  gpuPartition?: string;
  account?: string;
  gpuGres: string;
  wrapCommand: string;
}

export interface AppConfig {
  nodeEnv: string;
  jwtSecret: string;
  accessTtlSeconds: number;
  refreshTtlDays: number;
  starterCredits: number;
  adminEmails: string[];
  enableDemoTopup: boolean;
  frontendUrl: string;
  currency: string;
  schedulerMode: SchedulerMode;
  stripe: { secretKey?: string; webhookSecret?: string };
  paypal: { clientId?: string; clientSecret?: string; webhookId?: string; baseUrl: string };
  slurm: SlurmConfig;
}

const DEV_SECRET = 'dev-only-insecure-secret-change-me';
const int = (v: string | undefined, d: number) => {
  const n = parseInt(v ?? '', 10);
  return Number.isFinite(n) ? n : d;
};
const opt = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

/** Read lazily so tests (and dotenv) can change process.env before first use. */
export function getConfig(): AppConfig {
  const env = process.env;
  const nodeEnv = env.NODE_ENV || 'development';
  const production = nodeEnv === 'production';
  const jwtSecret = opt(env.JWT_SECRET) ?? '';
  if (production && jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set to a random string of at least 32 characters in production.');
  }
  const mode = (env.SCHEDULER_MODE || 'mock').toLowerCase() as SchedulerMode;
  if (!SCHEDULER_MODES.includes(mode)) {
    throw new Error(`SCHEDULER_MODE must be one of ${SCHEDULER_MODES.join(', ')} (got "${mode}").`);
  }

  return {
    nodeEnv,
    jwtSecret: jwtSecret || DEV_SECRET,
    accessTtlSeconds: int(env.JWT_ACCESS_TTL_SECONDS, 900),
    refreshTtlDays: int(env.JWT_REFRESH_TTL_DAYS, 7),
    starterCredits: int(env.STARTER_CREDITS, 250),
    adminEmails: (env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
    enableDemoTopup: (env.ENABLE_DEMO_TOPUP ?? (production ? 'false' : 'true')).toLowerCase() === 'true',
    frontendUrl: (opt(env.FRONTEND_URL) ?? 'http://localhost:3000').replace(/\/+$/, ''),
    currency: (opt(env.PAYMENT_CURRENCY) ?? 'USD').toUpperCase(),
    schedulerMode: mode,
    stripe: { secretKey: opt(env.STRIPE_SECRET_KEY), webhookSecret: opt(env.STRIPE_WEBHOOK_SECRET) },
    paypal: {
      clientId: opt(env.PAYPAL_CLIENT_ID),
      clientSecret: opt(env.PAYPAL_CLIENT_SECRET),
      webhookId: opt(env.PAYPAL_WEBHOOK_ID),
      baseUrl: (env.PAYPAL_ENV || 'sandbox').toLowerCase() === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com',
    },
    slurm: {
      host: opt(env.SLURM_SSH_HOST),
      port: int(env.SLURM_SSH_PORT, 22),
      username: opt(env.SLURM_SSH_USER),
      privateKeyPath: opt(env.SLURM_SSH_PRIVATE_KEY_PATH),
      privateKey: opt(env.SLURM_SSH_PRIVATE_KEY)?.replace(/\\n/g, '\n'),
      passphrase: opt(env.SLURM_SSH_PASSPHRASE),
      password: opt(env.SLURM_SSH_PASSWORD),
      hostKeyFingerprint: opt(env.SLURM_SSH_HOST_KEY_SHA256),
      partition: opt(env.SLURM_PARTITION),
      gpuPartition: opt(env.SLURM_GPU_PARTITION),
      account: opt(env.SLURM_ACCOUNT),
      gpuGres: opt(env.SLURM_GPU_GRES) ?? 'gpu',
      wrapCommand: opt(env.SLURM_WRAP_COMMAND) ?? 'hostname && sleep 30',
    },
  };
}
