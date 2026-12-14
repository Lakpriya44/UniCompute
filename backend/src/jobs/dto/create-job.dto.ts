import { IsBoolean, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** Same list as the frontend's WORKLOADS (frontend/src/types/hpc.ts). */
export const WORKLOADS = ['Machine learning', 'Scientific simulation', 'Data processing', 'General computing'] as const;
export type WorkloadType = (typeof WORKLOADS)[number];

/**
 * Per-job resource limits. Must match LIMITS in frontend/src/lib/scheduler.ts.
 *
 * NOTE: the client SRS (9 Nov 2026) mentions a default maximum run time of 2 hours.
 * MAX_RUNTIME_MINUTES is left at 1440 to match the current frontend and the existing
 * e2e tests; change all three together once the limit is confirmed.
 */
export const JOB_LIMITS = {
  cpu: { min: 1, max: 64 },
  gpu: { min: 0, max: 4 },
  ramGb: { min: 1, max: 256 },
  runtimeMinutes: { min: 1, max: 1440 },
} as const;

/** POST /jobs body. Unknown fields (including userId) are rejected by the global ValidationPipe. */
export class CreateJobDto {
  @IsString()
  @IsNotEmpty({ message: 'Job name is required' })
  @MaxLength(80, { message: 'Job name cannot exceed 80 characters' })
  name!: string;

  @IsIn(WORKLOADS, { message: `Workload must be one of: ${WORKLOADS.join(', ')}` })
  workload!: WorkloadType;

  @IsInt({ message: 'CPU cores must be a whole number' })
  @Min(JOB_LIMITS.cpu.min, { message: `CPU cores must be at least ${JOB_LIMITS.cpu.min}` })
  @Max(JOB_LIMITS.cpu.max, { message: `CPU cores cannot exceed ${JOB_LIMITS.cpu.max}` })
  cpu!: number;

  @IsInt({ message: 'GPU count must be a whole number' })
  @Min(JOB_LIMITS.gpu.min, { message: `GPU count cannot be negative` })
  @Max(JOB_LIMITS.gpu.max, { message: `GPU count cannot exceed ${JOB_LIMITS.gpu.max}` })
  gpu!: number;

  @IsInt({ message: 'RAM must be a whole number of GB' })
  @Min(JOB_LIMITS.ramGb.min, { message: `RAM must be at least ${JOB_LIMITS.ramGb.min} GB` })
  @Max(JOB_LIMITS.ramGb.max, { message: `RAM cannot exceed ${JOB_LIMITS.ramGb.max} GB` })
  ramGb!: number;

  @IsInt({ message: 'Runtime must be a whole number of minutes' })
  @Min(JOB_LIMITS.runtimeMinutes.min, { message: `Runtime must be at least ${JOB_LIMITS.runtimeMinutes.min} minute` })
  @Max(JOB_LIMITS.runtimeMinutes.max, { message: `Runtime cannot exceed ${JOB_LIMITS.runtimeMinutes.max} minutes` })
  runtimeMinutes!: number;

  /** May be empty, but must be present (the frontend always sends it). */
  @IsString()
  @MaxLength(500, { message: 'Description cannot exceed 500 characters' })
  description!: string;

  /** Mock scheduler only: make the job fail at half its run time. */
  @IsOptional()
  @IsBoolean()
  simulateFailure?: boolean;
}
