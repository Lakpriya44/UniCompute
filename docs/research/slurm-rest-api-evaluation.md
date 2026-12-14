# UNICOM-58: Slurm REST API (slurmrestd) for job submission and status

**Status:** Desk research against the Slurm 26.11 documentation. Not tested: we have no slurmrestd instance.

## 1. What slurmrestd is

`slurmrestd` is an optional Slurm daemon that exposes `slurmctld` and `slurmdbd` as a JSON REST API described by an OpenAPI specification (served at `/openapi.json`). The site has to build Slurm with the REST and JWT dependencies and run the daemon. UniCompute cannot enable it on its own.

## 2. Endpoints we would use (API version v0.0.46 in Slurm 26.11)

| Purpose | Method and path |
|---|---|
| Submit | `POST /slurm/v0.0.46/job/submit` |
| Job by ID | `GET /slurm/v0.0.46/job/{job_id}` |
| Cancel or signal | `DELETE /slurm/v0.0.46/job/{job_id}` |
| List jobs | `GET /slurm/v0.0.46/jobs/` |
| Nodes (capacity) | `GET /slurm/v0.0.46/nodes/` |
| Finished job (accounting) | `GET /slurmdb/v0.0.46/job/{job_id}` |

**Versioning:** each `v0.0.4x` data parser is added in one Slurm release and removed about two years later. A Slurm release keeps only the last three. Our adapter would have to target the version the university runs and be updated when the cluster is upgraded. The Slurm documentation recommends generating a client for one version from the OpenAPI spec and committing it.

## 3. Authentication

- **JWT** (`AuthAltTypes=auth/jwt` in `slurm.conf` and `slurmdbd.conf`, with a shared HS256 key or a JWKS file for RS256). Requests carry `X-SLURM-USER-NAME` and `X-SLURM-USER-TOKEN`.
- Tokens come from `scontrol token`, with a default lifespan of 1800 seconds. Users can create tokens for themselves; only root or `SlurmUser` can create them for other users. Administrators can turn off user token creation.
- **Local mode** (UNIX socket, kernel-authenticated user) only works on a cluster host, so it does not fit a backend running outside the cluster.

For UniCompute this means either a service-account token renewed by the backend, or per-user tokens issued by the HPC team. Either way the administrators must agree to it.

## 4. Security notes from the Slurm documentation

- slurmrestd is **not designed to be internet facing**. It should sit on a trusted network, behind a proxy that adds TLS 1.3. slurmrestd itself serves only plain HTTP.
- It has no protection against man-in-the-middle or replay attacks, and it trusts the user headers it receives.
- It must run as a dedicated unprivileged user (not root or `SlurmUser`).

## 5. Comparison with the SSH adapter

| | SSH (built) | slurmrestd |
|---|---|---|
| Needs from the HPC team | Service account with SSH to a login node | slurmrestd deployed, JWT enabled, network path from our backend, tokens |
| Output format | Text from `squeue` / `sacct`, parsed by us | Structured JSON with an OpenAPI schema |
| Command injection risk | Present; mitigated by quoting and numeric ID checks | None (no shell) |
| Version coupling | Low (CLI output is stable with explicit format flags) | High (`v0.0.4x` paths change across releases) |
| Per-user identity | Hard (one Unix account) | Possible through tokens per user |
| Load on login node | One SSH session, a command per query | None on the login node |

## 6. Recommendation (for team review)

slurmrestd is the cleaner long-term interface if the university runs it. It cannot be our first step, because it depends on decisions only the HPC team can make. Keep SSH for the pilot and ask question 2 in the README. If slurmrestd is available, add a `SlurmRestAdapter` behind `SchedulerPort` and select it with a new `SCHEDULER_MODE` value. No changes to Job Management are needed.
