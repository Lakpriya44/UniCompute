import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { AuthUser, CurrentUser } from '../common/decorators';
import { CreateJobDto } from './dto/create-job.dto';
import { JobResponseDto } from './dto/job-response.dto';
import { JobResultsDto } from './dto/job-results.dto';
import { JobsService } from './jobs.service';

@Controller('jobs')
export class JobsController {
  constructor(private readonly jobsService: JobsService) {}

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

  @Get(':id/results')
  async getJobResults(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<JobResultsDto> {
    return this.jobsService.getResults(user.id, id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelJob(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<JobResponseDto> {
    return this.jobsService.cancelJob(user.id, id);
  }
}
