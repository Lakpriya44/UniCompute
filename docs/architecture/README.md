# Architecture

| Document | Status |
|---|---|
| [ADR-001 Technology stack](../decisions/ADR-001-technology-stack.md) | Proposed, under mentor review |
| [ADR-002 Modular monolith](../decisions/ADR-002-modular-monolith.md) | Accepted by team, mentor review pending |
| [Simulator vs single-GPU pilot](simulator-vs-gpu-pilot.md) | Current for Sprint 2 |
| C4 diagrams C1–C3 (below) | Draft, under mentor review |

## C4 diagrams

The diagrams follow the [C4 model](https://c4model.com/). Grey dashed boxes are external systems that are pending approval or not yet chosen.

| Decision | Made by | Date |
|---|---|---|
| C4 model C1–C3 as the architecture views | Team | TBC |
| Sign-off of C1–C3 | Mentor | Pending |

### C1: System context

Who uses UniCompute and which external systems it depends on.

![C1 system context](c4/c1-system-context.png)

![C1 key](c4/c1-key.png)

### C2: Containers

Web Application (Next.js), Backend API (NestJS modular monolith) and Database (PostgreSQL).

![C2 containers](c4/c2-containers.png)

![C2 key](c4/c2-key.png)

### C3: Components of the Backend API

The NestJS modules and adapters inside the Backend API. See [ADR-002](../decisions/ADR-002-modular-monolith.md) for the module rules.

![C3 components](c4/c3-components-backend-api.png)

![C3 key](c4/c3-key.png)
