import { JobResultReference, SchedulerJobStatus } from '../../scheduler/scheduler.port';

/**
 * GET /jobs/:id/results. Log and output references for one of the caller's jobs.
 * References point at files on the cluster; their contents are not returned.
 */
export class JobResultsDto {
  jobId!: string;
  status!: SchedulerJobStatus;
  available!: boolean;
  /** Why nothing is available yet (mock mode, job not started, not configured); null when available. */
  message!: string | null;
  references!: JobResultReference[];
}
