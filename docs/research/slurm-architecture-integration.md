# UNICOM-57: Slurm architecture and middleware integration points

**Status:** Desk research. Not validated on the university cluster.

## 1. Slurm components that matter to UniCompute

| Component | Role | How UniCompute meets it |
|---|---|---|
| `slurmctld` | Central controller: queue, scheduling, job state | Indirectly, through `sbatch`, `squeue`, `scancel`, `scontrol` (SSH) or through `slurmrestd` |
| `slurmd` | Daemon on each compute node; runs job steps | Never directly. Jobs run there, output goes to the shared filesystem |
| `slurmdbd` + database | Accounting: finished jobs, elapsed time, usage | `sacct` (SSH) or `/slurmdb/...` endpoints (REST). Needed to read finished jobs and charge by elapsed time |
| `slurmrestd` | Optional REST front end to `slurmctld` and `slurmdbd` | Only if the site runs it (see UNICOM-58) |
| Login node | Where users run Slurm commands | SSH target for `SlurmSshAdapter` (see UNICOM-59) |
| Authentication (MUNGE, optionally JWT) | Proves who is calling Slurm | SSH: the Unix account. REST: a JWT for a Slurm user |
| Shared filesystem | Job input and output | Output paths for logs and results (`SLURM_OUTPUT_DIR`) |

## 2. Where UniCompute's middleware plugs in

```
Browser -> Next.js relay (/api/hpc) -> NestJS API
   Job Management (validation, ownership, credits)
        -> SchedulerPort (scheduler.port.ts)
             -> MockSchedulerAdapter    (SCHEDULER_MODE=mock)
             -> SlurmSshAdapter         (SCHEDULER_MODE=slurm)  -> SSH -> login node -> slurmctld / slurmdbd
             -> SlurmRestAdapter        (not built)              -> HTTPS -> slurmrestd -> slurmctld / slurmdbd
```

Integration points, each already a method on `SchedulerPort`:

| Need | Port method | Slurm over SSH | slurmrestd |
|---|---|---|---|
| Submit | `submit` | `sbatch --parsable ...` | `POST /slurm/v0.0.4x/job/submit` |
| Status of an active job | `getStatus` | `squeue -j <id>` | `GET /slurm/v0.0.4x/job/{job_id}` |
| Status of a finished job | `getStatus` | `sacct -j <id>` | `GET /slurmdb/v0.0.4x/job/{job_id}` |
| Cancel | `cancel` | `scancel <id>` | `DELETE /slurm/v0.0.4x/job/{job_id}` |
| Cluster capacity | `getAvailability` | `scontrol show node -o`, `squeue` | `GET /slurm/v0.0.4x/nodes/`, `GET /slurm/v0.0.4x/jobs/` |
| Log and output locations | `getResultReferences` | `--output` / `--error` paths | Same `sbatch` options in the job description |

Rules that stay in UniCompute regardless of adapter (ADR-002, rule 3): per-job limits, the check against total cluster capacity, credit reservation and settlement, and job ownership.

## 3. Mapping Slurm states to platform states

Platform states are `Pending`, `Running`, `Completed`, `Failed`, `Cancelled`. The mapping is implemented in `backend/src/scheduler/slurm-parsers.ts` (`mapSlurmState`) and covered by `backend/test/slurm-ssh.adapter.spec.ts`. Slurm has more states (for example `TIMEOUT`, `OUT_OF_MEMORY`, `NODE_FAIL`, `PREEMPTED`). They collapse into `Failed`, so the reason is shown through `failureReason`.

## 4. Gaps and risks

- **Identity:** jobs currently run under one service account. Per-user Slurm accounts, fair share and quotas depend on the site's policy (see open questions in the README).
- **Scripts and inputs:** jobs run a fixed `SLURM_WRAP_COMMAND`. Uploading scripts and staging input is a separate story (UNICOM-107 and the upload story).
- **Accounting:** without `slurmdbd`, finished jobs cannot be read and are reported as lost.
- **Polling load:** status is read on demand when users load their jobs. On a real cluster this needs rate limits or caching agreed with the administrators.
