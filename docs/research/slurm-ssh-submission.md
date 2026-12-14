# UNICOM-59: SSH-based Slurm job submission

**Status:** Implemented as `SlurmSshAdapter` (`backend/src/scheduler/slurm-ssh.adapter.ts`). Unit-tested with a stubbed SSH connection (`backend/test/slurm-ssh.adapter.spec.ts`). **Not yet run against a real cluster.**

## 1. How it works

1. The backend keeps one reusable SSH connection (`ssh2`) to the cluster login node, as the service account set in `SLURM_SSH_USER`.
2. **Submit:** `sbatch --parsable` with `--job-name`, `--cpus-per-task`, `--mem`, `--time`, `--comment=<platform job id>`, optional `--gres`, `--partition`, `--account`, `--output` / `--error` (when `SLURM_OUTPUT_DIR` is set), and `--wrap=<SLURM_WRAP_COMMAND>`. The numeric job ID printed by sbatch becomes `schedulerJobId`.
3. **Status:** `squeue -j <id>` for active jobs, then `sacct -j <id>` for finished ones, with `SLURM_TIME_FORMAT=%s` so times are parsed as epoch seconds.
4. **Cancel:** `scancel <id>`, after checking that the job is not already finished.
5. **Capacity:** `scontrol show node -o` and `squeue` for running and queued counts.

## 2. Security measures already in the code

- Every dynamic argument is shell-quoted, and job names are sanitised (`shellQuote`, `sanitizeJobName`).
- Job IDs must be numeric before any command that uses them runs.
- Host key pinning with `SLURM_SSH_HOST_KEY_SHA256`. The backend logs a warning when it is not set.
- Credentials (key, passphrase or password) come only from environment variables.
- If SSH fails, a job is never marked as failed: the last known state is kept.

## 3. Risks and limits

| Risk | Impact | Mitigation / next step |
|---|---|---|
| One shared Unix account | All jobs run as the same user, so Slurm accounting and fair share cannot tell users apart | Agree a policy with the HPC team. Per-user accounts may need slurmrestd tokens or sudo rules |
| Text parsing | Output format changes could break parsing | Explicit `-o` format strings and `-P` for `sacct`. Re-test parsers on the real Slurm version |
| Login-node load | Each status read runs commands | Status cache (1.5 s) exists. Polling limits to be agreed |
| Fixed command | Users cannot run their own workloads yet | UNICOM-107: submit a generated batch script. Upload is a separate story |
| No accounting | Finished jobs read as lost | Requires `slurmdbd` on the cluster |
| Key handling | A leaked key gives cluster access as the service account | Restricted account, key with passphrase, host key pinned, secrets kept out of the repository |

## 4. Pilot checklist

1. Service account and SSH access to a login node (HPC admin approval).
2. Set `SCHEDULER_MODE=slurm`, `SLURM_SSH_*`, `SLURM_SSH_HOST_KEY_SHA256`, and partition, account and GPU gres from the site.
3. Set `SLURM_OUTPUT_DIR` to an existing shared directory.
4. Submit one small CPU job, then one single-GPU job. Check that the state in UniCompute matches `squeue` / `sacct`, that cancel works, and that credits settle from elapsed time.
5. Record the results here. Until then, no results are claimed.
