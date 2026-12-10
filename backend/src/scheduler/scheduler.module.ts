import { Logger, Module } from '@nestjs/common';
import { getConfig } from '../config/config';
import { MockSchedulerAdapter } from './mock-scheduler.adapter';
import { SCHEDULER_PORT } from './scheduler.port';
import { SlurmDryRunAdapter } from './slurm-dry-run.adapter';
import { SlurmSshAdapter } from './slurm-ssh.adapter';

@Module({
  providers: [
    MockSchedulerAdapter,
    SlurmSshAdapter,
    {
      provide: SCHEDULER_PORT,
      inject: [MockSchedulerAdapter, SlurmSshAdapter],
      useFactory: (mock: MockSchedulerAdapter, slurm: SlurmSshAdapter) => {
        const cfg = getConfig();
        const logger = new Logger('SchedulerModule');
        if (cfg.schedulerMode === 'slurm') {
          const s = cfg.slurm;
          if (!s.host || !s.username || !(s.privateKey || s.privateKeyPath || s.password)) {
            throw new Error('SCHEDULER_MODE=slurm requires SLURM_SSH_HOST, SLURM_SSH_USER and a key or password.');
          }
          logger.log(`Using REAL Slurm over SSH (${s.username}@${s.host}:${s.port})`);
          return slurm;
        }
        if (cfg.schedulerMode === 'dry-run') {
          logger.log('Using the MOCK scheduler in DRY-RUN mode: Slurm scripts and commands are generated and logged, nothing is sent over SSH');
          return new SlurmDryRunAdapter(mock);
        }
        logger.log('Using the MOCK Slurm scheduler');
        return mock;
      },
    },
  ],
  exports: [SCHEDULER_PORT, MockSchedulerAdapter],
})
export class SchedulerModule {}
