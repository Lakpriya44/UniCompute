import { Controller, Get, Inject } from '@nestjs/common';
import { ClusterResourceAvailability, SCHEDULER_PORT, SchedulerPort } from '../scheduler/scheduler.port';

/** Cluster capacity for the dashboard. Any signed-in user (the global auth guard applies). */
@Controller('resources')
export class ResourcesController {
  constructor(@Inject(SCHEDULER_PORT) private readonly scheduler: SchedulerPort) {}

  @Get('availability')
  getAvailability(): Promise<ClusterResourceAvailability> {
    return this.scheduler.getAvailability();
  }
}
