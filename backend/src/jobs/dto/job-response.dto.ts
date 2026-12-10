import { SchedulerJobStatus } from '../../scheduler/scheduler.port';

/**
 * Job as returned by the API. Shape matches the frontend's HPCJob (frontend/src/types/hpc.ts)
 * plus schedulerJobId and failureReason. The owner's userId is deliberately not included.
 */
export class JobResponseDto {
  id!: string;
  schedulerJobId!: string;
  name!: string;
  workload!: string;
  cpu!: number;
  gpu!: number;
  ramGb!: number;
  runtimeMinutes!: number;
  description!: string;
  simulateFailure!: boolean;
  status!: SchedulerJobStatus;
  /** ISO 8601 */
  submittedAt!: string;
  startedAt!: string | null;
  finishedAt!: string | null;
  estimatedCredits!: number;
  chargedCredits!: number;
  /** 0-100 */
  progress!: number;
  failureReason!: string | null;
}
