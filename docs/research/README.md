# Scheduler integration research

Desk research for the Slurm integration (UNICOM-57, UNICOM-58, UNICOM-59). It is based on the current Slurm documentation (Slurm 26.11) and on the code already in this repository. **Nothing here has been tested against the university cluster**: we have no HPC access yet. Site-specific facts are listed as open questions for the HPC administrators.

| Note | Jira | Question |
|---|---|---|
| [Slurm architecture and integration points](slurm-architecture-integration.md) | UNICOM-57 | Which Slurm components does UniCompute touch, and where does our middleware plug in? |
| [Slurm REST API (slurmrestd)](slurm-rest-api-evaluation.md) | UNICOM-58 | Can slurmrestd replace SSH for submit and status queries? |
| [SSH-based job submission](slurm-ssh-submission.md) | UNICOM-59 | How does submission over SSH work, and what are its risks? |

## Summary

- Both access paths fit behind the existing `SchedulerPort` (`backend/src/scheduler/scheduler.port.ts`). Choosing one does not change Job Management, credits or ownership rules.
- **SSH** (`SlurmSshAdapter`) is already built and unit-tested with a stubbed connection. It needs only a service account with SSH access to a login node, which makes it the most likely option for a first pilot.
- **slurmrestd** gives structured JSON and no shell commands, but it needs the cluster to run and expose `slurmrestd` with JWT authentication, which only the HPC administrators can enable.
- Proposed direction (for team review, not yet decided): use SSH for the single-GPU pilot, and ask the HPC administrators whether slurmrestd is available. If it is, add a `SlurmRestAdapter` behind the same port.

## Questions for the HPC administrators

1. Can UniCompute have a service account, and may it submit on behalf of users, or must each user submit as themselves?
2. Is `slurmrestd` deployed? If so, which version, which `data_parser` version (`v0.0.4x`), and is JWT (`AuthAltTypes=auth/jwt`) enabled?
3. Is accounting (`slurmdbd`, `sacct`) enabled? We need it to read finished jobs and charge by elapsed time.
4. Partitions, accounts, QoS and the GPU `gres` name we should use.
5. A shared directory where jobs can write output (for `SLURM_OUTPUT_DIR`), and how users can retrieve files from it.
6. Limits on login-node usage: how often may we poll `squeue` / `sacct`, and how many SSH sessions are allowed?
