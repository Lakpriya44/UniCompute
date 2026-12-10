import { Module } from '@nestjs/common';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';
import { SchedulerModule } from '../scheduler/scheduler.module';
import { WalletModule } from '../wallet/wallet.module';

@Module({
  imports: [SchedulerModule, WalletModule],
  controllers: [JobsController],
  providers: [JobsService],
  exports: [JobsService],
})
export class JobsModule {}
