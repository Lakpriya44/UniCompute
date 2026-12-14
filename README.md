# UniCompute
<<<<<<< HEAD
UniCompute is a university HPC resource management platform that simplifies access to High-Performance Computing resources through a secure, user-friendly interface. It helps users select CPU/GPU resources, upload jobs, and generate SLURM job scripts without manually writing complex commands.

## Local database (Docker Compose)

1. Copy `.env.example` to `.env` (optional: change `POSTGRES_PASSWORD`).
2. Start Postgres 16 and Adminer: `docker compose up -d`
3. In `backend/.env`, set `DATABASE_URL` with the same user, password, port and database, for example
   `postgresql://unicompute:unicompute_secret@127.0.0.1:5432/unicompute?schema=public`
4. Start the backend. `GET /api/v1/health` should report `"database":"postgres"`, not `"memory"`.
5. Adminer: http://127.0.0.1:8080 (server `db`, credentials from `.env`).

Ports are bound to `127.0.0.1` only. These are local development credentials, not for any shared server.
=======

UniCompute is a university High-Performance Computing (HPC) resource management platform designed to simplify access to computing resources through a secure and user-friendly interface.

The platform aims to help users select CPU and GPU resources, submit and monitor computing jobs, manage storage, and access HPC resources without manually handling complex scheduler commands.

## Main Features

The platform features include (see Current Development Status for what is built today):

- **Resource Management:** View available CPU, GPU, and memory resources.
- **Job Management:** Submit jobs and monitor their execution status.
- **Storage Management:** Manage storage resources separately from processing resources.
- **Resource Sharing:** Allow resource owners to share resources with groups through permissions.
- **GPU Reservations:** Reserve GPU resources for future time periods.
- **Credit Management:** Support usage-based resource charging and credit management.
- **ML Resource Advisor:** Recommend suitable computing resources based on job requirements.

## Technology Stack

The stack is proposed in [ADR-001](docs/decisions/ADR-001-technology-stack.md) and is under mentor review.

| Component | Technology | Status |
|---|---|---|
| Frontend | Next.js, React, TypeScript | In use |
| Main Backend | Node.js, TypeScript, NestJS (modular monolith) | In use |
| Database | PostgreSQL | In use |
| ORM | Prisma | In use |
| Scheduler Integration | Scheduler port: mock simulator, real Slurm over SSH | In use (Slurm not yet validated on the HPC cluster) |
| Development Environment | Docker, Docker Compose | Planned |
| ML Service | Python, FastAPI | Planned |

## Project Structure

Current structure of the `Dev` branch:

```text
UniCompute/
├── backend/          NestJS API (see backend/BACKEND.md)
│   ├── prisma/       Database schema and migrations
│   ├── src/          auth, users, jobs, scheduler, wallet, payments, resources, admin
│   └── test/         Unit and end-to-end tests
├── frontend/         Next.js web application
├── docs/
│   ├── architecture/ C4 diagrams (C1-C3) and simulator vs GPU pilot note
│   └── decisions/    Architecture Decision Records (ADR-001, ADR-002)
├── .gitignore
├── LICENSE
└── README.md
```

`docker-compose.yml` and `ml-service/` are planned and will be added when they are merged into `Dev`.

## Git Branching Strategy

The project follows a feature-branch workflow.

| Branch | Purpose |
|---|---|
| `main` | Stable project version |
| `Dev` | Team integration and development branch |
| `feature/*` | New feature development |
| `bugfix/*` | Bug fixes |
| `docs/*` | Documentation changes |
| `chore/*` | Configuration and maintenance tasks |

### Development Workflow

1. Create a feature branch from `Dev`.
2. Implement the assigned task in that branch.
3. Commit and push changes to the remote repository.
4. Create a Pull Request targeting `Dev`.
5. Request a review from another team member.
6. Merge after review and successful testing.
7. Merge stable, tested changes from `Dev` into `main` when appropriate.

Direct pushes to `main` and `Dev` should be avoided.

## Current Development Status

The project is in **Sprint 2**. Real HPC access has not been granted yet, so Sprint 2 focused on secure access and a scheduler-ready job workflow.

**Implemented in Sprint 2:**

- **Authentication:** Sign-in with JWT access tokens and refresh tokens; logout revokes the refresh token.
- **Roles and ownership:** RESEARCHER and ADMIN roles. Users can only see their own jobs; admin routes are restricted to admins.
- **Job management:** Submit, list, view and cancel jobs, with validated CPU, GPU, memory and runtime limits.
- **Scheduler modes:** One scheduler interface selected with `SCHEDULER_MODE`: `mock` (in-process simulator) and `slurm` (SSH-based adapter).
- **Wallet:** Credits are reserved when a job is submitted and settled when it ends. Payments run in sandbox mode only.
- **Frontend:** Unified sign-in and dashboard built with Next.js.

**In progress (not yet merged into `Dev`):**

- Slurm dry-run mode that generates the `.slurm` script and shows simulated Slurm commands.
- Connecting the frontend job screens to the backend API.
- Access-control tests for ownership (404) and admin routes (403).

**Planned or awaiting external access:**

- Real Slurm job submission on the university HPC cluster (awaiting HPC access and approval).
- GPU reservations, storage management, group permissions, notifications, promotional tokens and the ML Resource Advisor.
- University identity provider (SSO) and a production payment provider.

**Note:** Job execution is currently simulated. No results shown so far come from a real HPC cluster.

## Contribution Guidelines

All team members should:

- Work on their assigned feature or task branches.
- Follow the agreed branch naming conventions.
- Write clear commit messages.
- Create Pull Requests for code changes.
- Review and test changes before merging.
- Keep project documentation updated.

## Project Goal

The overall goal of UniCompute is to provide a centralized platform that makes university HPC resources easier to access, manage, share, and utilize.
>>>>>>> origin/Dev
