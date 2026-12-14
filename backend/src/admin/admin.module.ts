import { Module } from '@nestjs/common';
import { JobsModule } from '../jobs/jobs.module';
import { UsersModule } from '../users/users.module';
import { WalletModule } from '../wallet/wallet.module';
import { AdminController } from './admin.controller';

@Module({
  imports: [UsersModule, JobsModule, WalletModule],
  controllers: [AdminController],
})
export class AdminModule {}
