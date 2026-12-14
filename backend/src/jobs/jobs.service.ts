import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { PrismaService } from '../prisma/prisma.service';
import { SCHEDULER_PORT, SchedulerPort } from '../scheduler/scheduler.port';
import { WalletService } from '../wallet/wallet.service';
import { roundCredits, formatCredits } from '../common/credits';
import { CreateJobDto } from './dto/create-job.dto';
import { JobResponseDto } from './dto/job-response.dto';
import { JobResultsDto } from './dto/job-results.dto';

export { roundCredits };

const RATES = {
  cpu: 0.5,
  gpu: 8.0,
  ramGb: 0.05,
} as const;

const ACTIVE = ['Pending', 'Running'];
const TERMINAL = ['Completed', 'Failed', 'Cancelled'];

export function calculateEstimatedCredits(
  cpu: number,
  gpu: number,
  ramGb: number,
  runtimeMinutes: number
): number {
  const hourlyRate = cpu * RATES.cpu + gpu * RATES.gpu + ramGb * RATES.ramGb;
  return roundCredits((hourlyRate * runtimeMinutes) / 60);
}

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(SCHEDULER_PORT) private readonly scheduler: SchedulerPort,
    private readonly wallet: WalletService
  ) {}

  async createJob(userId: string, dto: CreateJobDto): Promise<JobResponseDto> {
    const trimmedName = dto.name.trim();
    const trimmedDescription = dto.description.trim();

    if (!trimmedName) {
      throw new BadRequestException('Job name cannot be blank');
    }

    await this.assertClusterCanRun(dto);

    const estimatedCredits = calculateEstimatedCredits(dto.cpu, dto.gpu, dto.ramGb, dto.runtimeMinutes);

    // The balance check and the reservation (a new active job) happen under the user's wallet lock,
    // so two parallel submissions cannot both spend the same credits.
    return this.wallet.runExclusive(userId, async () => {
      const balance = await this.wallet.getBalance(userId);
      if (estimatedCredits > balance.available) {
        throw new HttpException(
          {
            statusCode: HttpStatus.PAYMENT_REQUIRED,
            error: 'Payment Required',
            message: `Insufficient credits. This job needs ${formatCredits(estimatedCredits)} credits but only ${formatCredits(balance.available)} are available.`,
          },
          HttpStatus.PAYMENT_REQUIRED
        );
      }

      const platformJobId = uuidv4();
      let schedulerInfo;
      try {
        schedulerInfo = await this.scheduler.submit({
          jobId: platformJobId,
          name: trimmedName,
          workload: dto.workload,
          cpu: dto.cpu,
          gpu: dto.gpu,
          ramGb: dto.ramGb,
          runtimeMinutes: dto.runtimeMinutes,
          simulateFailure: dto.simulateFailure ?? false,
        });
      } catch (err) {
        if (err instanceof HttpException) throw err;
        // Raw scheduler output (sbatch stderr, SSH errors) stays in the server log, not in the response.
        this.logger.error(`Scheduler rejected job for user ${userId}: ${err instanceof Error ? err.message : err}`);
        throw new ServiceUnavailableException(
          'The scheduler did not accept this job, so nothing was charged. Please try again shortly.'
        );
      }

      try {
        const jobRecord = await this.prisma.job.create({
          data: {
            id: platformJobId,
            userId,
            schedulerJobId: schedulerInfo.schedulerJobId,
            name: trimmedName,
            workload: dto.workload,
            cpu: dto.cpu,
            gpu: dto.gpu,
            ramGb: dto.ramGb,
            runtimeMinutes: dto.runtimeMinutes,
            description: trimmedDescription,
            simulateFailure: dto.simulateFailure ?? false,
            status: schedulerInfo.status,
            submittedAt: schedulerInfo.submittedAt,
            startedAt: schedulerInfo.startedAt,
            finishedAt: schedulerInfo.finishedAt,
            estimatedCredits,
            chargedCredits: 0,
            progress: schedulerInfo.progress,
            failureReason: schedulerInfo.failureReason,
          },
        });
        this.logger.log(`User ${userId} created Job ${jobRecord.id} (scheduler ID: ${jobRecord.schedulerJobId})`);
        return this.mapToResponse(jobRecord);
      } catch (err) {
        // Do not leave an orphan job running on the cluster if we failed to record it.
        await this.scheduler.cancel(schedulerInfo.schedulerJobId).catch(() => undefined);
        throw err;
      }
    });
  }

  async findAll(userId: string): Promise<JobResponseDto[]> {
    const jobs = await this.prisma.job.findMany({ where: { userId }, orderBy: { submittedAt: 'desc' } });
    const synced = await Promise.all(jobs.map((job: any) => this.syncJobState(job)));
    return synced.map((j: any) => this.mapToResponse(j));
  }

  async findAllForAdmin(): Promise<(JobResponseDto & { userId: string })[]> {
    const jobs = await this.prisma.job.findMany({ orderBy: { submittedAt: 'desc' } });
    const synced = await Promise.all(jobs.map((job: any) => this.syncJobState(job)));
    return synced.map((j: any) => ({ ...this.mapToResponse(j), userId: j.userId }));
  }

  async findById(userId: string, id: string): Promise<JobResponseDto> {
    const job = await this.findOwned(userId, id);
    return this.mapToResponse(await this.syncJobState(job));
  }

  /** Log and result references for one of the caller's jobs (404 for other users' jobs). */
  async getResults(userId: string, id: string): Promise<JobResultsDto> {
    const job = await this.syncJobState(await this.findOwned(userId, id));
    const refs = this.scheduler.getResultReferences(job.schedulerJobId, !!job.startedAt);
    return { jobId: job.id, status: job.status, ...refs };
  }

  async cancelJob(userId: string, id: string): Promise<JobResponseDto> {
    const owned = await this.findOwned(userId, id);
    // Sync first so a job that already finished in the scheduler is reported correctly, not cancelled.
    const job = await this.syncJobState(owned);

    if (TERMINAL.includes(job.status)) {
      throw new BadRequestException(`Cannot cancel a job in terminal status: ${job.status}`);
    }

    let schedulerResult;
    try {
      schedulerResult = await this.scheduler.cancel(job.schedulerJobId);
    } catch (err) {
      const latest = await this.syncJobState(job);
      if (TERMINAL.includes(latest.status)) {
        throw new BadRequestException(`Cannot cancel a job in terminal status: ${latest.status}`);
      }
      this.logger.error(`Scheduler cancel failed for ${id}: ${err instanceof Error ? err.message : err}`);
      throw new HttpException('The scheduler could not cancel this job. Please try again.', HttpStatus.BAD_GATEWAY);
    }

    const chargedCredits = roundCredits(job.estimatedCredits * schedulerResult.chargedFraction);
    const updated = await this.prisma.job.update({
      where: { id },
      data: {
        status: 'Cancelled',
        finishedAt: schedulerResult.finishedAt ?? new Date(),
        chargedCredits,
        progress: schedulerResult.progress,
        failureReason: null,
      },
    });

    this.logger.log(`Cancelled Job ${id} (charged credits: ${chargedCredits})`);
    return this.mapToResponse(updated);
  }

  /**
   * Rejects requests the cluster can never run (more than its total CPU, GPU or RAM) and
   * submissions while the scheduler is unreachable or the cluster is down. Per-job limits are
   * checked earlier by CreateJobDto; this covers the cluster's actual size, which can be smaller.
   */
  private async assertClusterCanRun(dto: CreateJobDto): Promise<void> {
    let availability;
    try {
      availability = await this.scheduler.getAvailability();
    } catch (err) {
      this.logger.error(`Could not read cluster availability: ${err instanceof Error ? err.message : err}`);
      throw new ServiceUnavailableException(
        'The scheduler is not reachable right now, so the job was not submitted. Please try again shortly.'
      );
    }

    if (availability.cluster === 'Unavailable') {
      throw new ServiceUnavailableException('The cluster is currently unavailable. Please try again later.');
    }

    const checks = [
      { label: 'CPU cores', requested: dto.cpu, total: availability.cpu.total, unit: '' },
      { label: 'GPUs', requested: dto.gpu, total: availability.gpu.total, unit: '' },
      { label: 'RAM', requested: dto.ramGb, total: availability.ramGb.total, unit: ' GB' },
    ];
    const tooLarge = checks
      .filter((c) => c.requested > c.total)
      .map((c) => `${c.label}: requested ${c.requested}${c.unit}, but the cluster has ${c.total}${c.unit} in total`);
    if (tooLarge.length > 0) {
      throw new UnprocessableEntityException(`This job can never run on this cluster. ${tooLarge.join('; ')}.`);
    }
  }

  private async findOwned(userId: string, id: string): Promise<any> {
    const job = await this.prisma.job.findFirst({ where: { id, userId } });
    // Same 404 for "does not exist" and "belongs to someone else" so IDs cannot be probed.
    if (!job) throw new NotFoundException(`Job with ID ${id} not found`);
    return job;
  }

  private async syncJobState(job: any): Promise<any> {
    if (!ACTIVE.includes(job.status)) return job;

    let info;
    try {
      info = await this.scheduler.getStatus(job.schedulerJobId);
    } catch (err) {
      // Scheduler unreachable: keep the last known state rather than guessing.
      this.logger.warn(`Could not read status for ${job.id}: ${err instanceof Error ? err.message : err}`);
      return job;
    }

    if (!info) {
      // The scheduler no longer knows this job (e.g. mock scheduler restarted). Fail it and release credits.
      return this.prisma.job.update({
        where: { id: job.id },
        data: {
          status: 'Failed',
          finishedAt: new Date(),
          chargedCredits: 0,
          failureReason: 'The scheduler lost track of this job. Reserved credits were released.',
        },
      });
    }

    const changed =
      job.status !== info.status ||
      job.progress !== info.progress ||
      (!job.startedAt && info.startedAt) ||
      (!job.finishedAt && info.finishedAt);
    if (!changed) return job;

    const terminal = TERMINAL.includes(info.status);
    const chargedCredits = terminal ? roundCredits(job.estimatedCredits * info.chargedFraction) : job.chargedCredits;

    return this.prisma.job.update({
      where: { id: job.id },
      data: {
        status: info.status,
        startedAt: info.startedAt ?? job.startedAt,
        finishedAt: info.finishedAt ?? job.finishedAt,
        progress: info.progress,
        chargedCredits,
        failureReason: info.failureReason ?? job.failureReason,
      },
    });
  }

  private mapToResponse(job: any): JobResponseDto {
    const iso = (d: any) => (d instanceof Date ? d.toISOString() : d ? String(d) : null);
    return {
      id: job.id,
      schedulerJobId: job.schedulerJobId,
      name: job.name,
      workload: job.workload,
      cpu: job.cpu,
      gpu: job.gpu,
      ramGb: job.ramGb,
      runtimeMinutes: job.runtimeMinutes,
      description: job.description,
      simulateFailure: job.simulateFailure,
      status: job.status,
      submittedAt: iso(job.submittedAt) as string,
      startedAt: iso(job.startedAt),
      finishedAt: iso(job.finishedAt),
      estimatedCredits: job.estimatedCredits,
      chargedCredits: job.chargedCredits,
      progress: job.progress,
      failureReason: job.failureReason,
    };
  }
}
