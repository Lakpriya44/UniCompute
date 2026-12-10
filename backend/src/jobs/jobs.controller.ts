import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, Post } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/decorators';
import { getConfig } from '../config/config';
import { SCHEDULER_PORT, SchedulerCommandLog, SchedulerPort } from '../scheduler/scheduler.port';
import { CreateJobDto } from './dto/create-job.dto';
import { JobResponseDto } from './dto/job-response.dto';
import { JobsService } from './jobs.service';

@Controller('jobs')
export class JobsController {
  constructor(
    private readonly jobsService: JobsService,
    @Inject(SCHEDULER_PORT) private readonly scheduler: SchedulerPort
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createJob(@CurrentUser() user: AuthUser, @Body() createJobDto: CreateJobDto): Promise<JobResponseDto> {
    return this.jobsService.createJob(user.id, createJobDto);
  }

  @Get()
  async getAllJobs(@CurrentUser() user: AuthUser): Promise<JobResponseDto[]> {
    return this.jobsService.findAll(user.id);
  }

  @Get(':id')
  async getJobById(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<JobResponseDto> {
    return this.jobsService.findById(user.id, id);
  }

  /**
   * The batch script and Slurm commands used for one of the caller's jobs.
   * Filled in SCHEDULER_MODE=dry-run; other modes return an empty log.
   */
  @Get(':id/slurm')
  async getSlurmActivity(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string
  ): Promise<SchedulerCommandLog | { mode: string; schedulerJobId: string; commands: [] }> {
    // findById enforces ownership (404 for other users' jobs) and syncs the latest state first.
    const job = await this.jobsService.findById(user.id, id);
    return (
      this.scheduler.getCommandLog?.(job.schedulerJobId) ?? {
        mode: getConfig().schedulerMode,
        schedulerJobId: job.schedulerJobId,
        commands: [],
      }
    );
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelJob(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<JobResponseDto> {
    return this.jobsService.cancelJob(user.id, id);
  }
}
