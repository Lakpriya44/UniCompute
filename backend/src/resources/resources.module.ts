import { Module } from '@nestjs/common';
import { SchedulerModule } from '../scheduler/scheduler.module';
import { ResourcesController } from './resources.controller';

@Module({
  imports: [SchedulerModule],
  controllers: [ResourcesController],
})
export class ResourcesModule {}
