# ADR-002: Modular Monolith Backend Architecture

- **Project:** UniCompute
- **Jira Issue:** UNICOM-96 (remaining criteria of UNICOM-13)
- **Date:** 10 December 2026
- **Status:** Accepted by team - Mentor review pending
- **Decided by:** Team (see Decision log)
- **Owner:** Chandima Wanasinghe (architecture)
- **Related:** [ADR-001 Technology Stack](ADR-001-technology-stack.md), [C4 diagrams](../architecture/README.md), [Simulator vs single-GPU pilot](../architecture/simulator-vs-gpu-pilot.md), [Scheduler integration research](../research/README.md)

## 1. Context

ADR-001 (proposed, under mentor review) chose NestJS for the main backend and left the backend architecture open: "Modular Monolith and Clean/Onion Architecture are directions to investigate."

The forces at this stage:

- Four students, six sprints, one shared backend.
- The domain has many parts (auth, jobs, scheduler, wallet, payments, storage, GPU reservations, notifications, admin) that need clear boundaries.
- Several external systems are not available yet or not chosen: real Slurm (no HPC access), payment provider, university identity provider, storage, email.
- Everything must run locally with Docker Compose and be easy to demo.

## 2. Decision

The backend is a **modular monolith**: one NestJS application, one deployable, one PostgreSQL database, split into NestJS modules with enforced boundaries.

### Module rules

1. **A module owns its tables.** Only the owning module reads or writes them through Prisma. No other module queries them directly.
2. **Modules talk through public services.** A module exports a service (its public API). Other modules import the module and call that service, never its repository, Prisma models or internal classes.
3. **Domain rules live in the module, not in adapters.** Example: job limits, credit reservation and settlement, and ownership checks live in Job Management / Wallet, not in the scheduler adapter.
4. **External systems sit behind ports and adapters.** The module defines a port (TypeScript interface). Adapters implement it and are chosen by configuration.

| Port | Adapters | State |
|---|---|---|
| Scheduler (`scheduler.port.ts`) | Mock, Slurm over SSH (`SCHEDULER_MODE=mock\|slurm`); slurmrestd adapter possible later | Built (SSH not yet validated on the cluster) |
| Payment | Stripe sandbox, PayPal sandbox | Built (sandbox only) |
| Storage access | To be decided | Later |
| Email / notification | To be decided | Later |
| Identity provider | Local JWT now, university SSO later | Later |

5. **No cyclic module dependencies.** If two modules need each other, the shared part moves to a third module or is replaced by an event.

### Modules (from the C3 diagram)

API controllers, Auth & RBAC, Resource Inventory, Group Access Control, GPU Reservation, Job Management, Scheduler Adapter, Storage Management (+ Storage Access Adapter), Wallet & Billing, Promotional Tokens, Usage Threshold Monitor, Notification Management (+ Email Adapter), Resource Advisor (later), Administration & Audit, Persistence.

## 3. Alternatives considered

| Option | Why not chosen now |
|---|---|
| **Microservices** | Separate deployables, network calls, distributed data and more infrastructure for a four-person student team. No scaling need yet that justifies it. ADR-001 already says to avoid unnecessary microservice separation. |
| **Full Clean / Onion Architecture in every module** | Extra layers (entities, use cases, repositories, mappers) for modules that are mostly CRUD. We keep the useful part, ports and adapters at the edges, where the external systems are. |
| **Plain layered monolith (no module rules)** | Fast at first, but any service can query any table, so it can't be split later and ownership is unclear. |

## 4. Consequences

**Positive**
- One build, one deploy, one database: simple to run, test and demo.
- Clear ownership per module matches the team's areas of work.
- Real Slurm, payment, storage and identity can be added by writing an adapter, without changing domain code.
- A module with its own tables and service API can later become a separate service if needed.

**Negative / risks**
- Boundaries are kept by convention and review, not by the runtime. A lint rule or review checklist is needed to stop cross-module Prisma access.
- One database means one schema migration history shared by all modules.
- A fault in one module can affect the whole process.

## 5. Decision log

| Decision | Made by | Date | Notes |
|---|---|---|---|
| Modular monolith, not microservices | Team | TBC | Mentor reviewing as part of the C4 review |
| Modules own their tables, talk through services | Team | TBC | |
| Ports and adapters for external systems | Team | TBC | |
| Mock-first scheduler, real Slurm only with HPC approval | Team | TBC | See simulator vs pilot note |
| SSH for Slurm access, slurmrestd as an option | Team | TBC | Research done (UNICOM-57/58/59, see [docs/research](../research/README.md)). Proposed: SSH for the pilot, slurmrestd if the HPC team runs it. Pending team review |
| Storage separate from compute | Client | TBC | |
| Redis / WebSockets deferred, polling for now | Team | TBC | |
| Resource Advisor (ML) deferred to a later sprint | Team | TBC | Deployment (module or separate Python/FastAPI service) decided then |
