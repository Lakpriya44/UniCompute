# Simulator vs single-GPU pilot

- **Jira Issue:** UNICOM-96
- **Date:** 10 December 2026
- **Owner:** Chandima Wanasinghe

## 1. Why this note exists

The original Sprint 2 goal was to run a **real GPU job** on the university cluster. The team has **no HPC access yet**, so the goal was re-scoped to:

> Secure access and a scheduler-based job workflow **ready to connect** to real Slurm.

| Decision | Made by | Date |
|---|---|---|
| Re-scope Sprint 2 from "real GPU job" to "ready to connect to real Slurm" | Team | TBC |
| Mock-first; real Slurm only with HPC admin approval | Team | TBC |
| Limited real Slurm / GPU pilot in Sprint 4, only if access is granted | Team (scope plan) | TBC |

## 2. Scheduler modes

The backend selects a scheduler adapter with `SCHEDULER_MODE` (see ADR-002, scheduler port).

| Mode | What it does | Use |
|---|---|---|
| `mock` | In-process simulator. A job waits about 8 s, runs about 45 s. FIFO queue with CPU / GPU / RAM capacity (default 128 / 8 / 512 GB). | Development, tests |
| `dry-run` | Mock job states **plus** the generated `.slurm` script and the exact `sbatch --parsable`, `squeue`, `sacct` and `scancel` commands with simulated output. Shown in the backend log and at `GET /api/v1/jobs/:id/slurm`. | Client demo |
| `slurm` | Real cluster over SSH (`slurm-ssh.adapter.ts`). Needs HPC admin approval. Currently submits with `sbatch --wrap` instead of the generated script (UNICOM-107). | Pilot, once approved |

## 3. What mock and dry-run prove

- The full job workflow through the API: submit, list, view, cancel, and the states `Pending → Running → Completed / Failed / Cancelled`.
- Domain rules: per-job limits (CPU 1–64, GPU 0–4, RAM 1–256 GB, runtime 1–1440 min), credit reservation and settlement, 402 when credits are short.
- Security: authentication, another user's job returns 404, admin routes return 403.
- The scheduler port is complete enough that Job Management doesn't change when the adapter changes.
- The translation from a job request to a Slurm batch script and Slurm commands (dry-run) is correct in form and can be reviewed by the HPC admins.

## 4. What they do not prove

- That the cluster accepts the script: partitions, accounts, QoS, GPU `gres` names and module loads are site-specific and not yet known.
- Real queue times, real run times, real failures (out of memory, node failure, preemption, time limit).
- GPU allocation and isolation on a real node; CUDA / driver compatibility.
- SSH connectivity, authentication and rate limits against the login node.
- Parsing of real `squeue` / `sacct` output under load, and status polling cost.
- File staging: input upload and output retrieval with real storage.
- Accurate credit charges from real `sacct` accounting.

**Mock and dry-run output must never be presented as a real HPC run.**

## 5. Single-GPU pilot (when access is granted)

Goal: run one small job on one GPU end to end through `SCHEDULER_MODE=slurm`.

Needed first:
1. HPC admin approval, a service account and SSH access to a login node.
2. Site details: partition, account, QoS, GPU `gres` string, limits.
3. UNICOM-107: submit the generated `.slurm` script instead of `sbatch --wrap`.
4. Optionally, test against the Dockerized Slurm cluster first (UNICOM-63).

Pass criteria: the job reaches `Completed` in UniCompute, the state matches `sacct`, cancel works with `scancel`, and the credit charge is settled from real accounting.
