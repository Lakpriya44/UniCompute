# UniCompute
UniCompute is a university HPC resource management platform that simplifies access to High-Performance Computing resources through a secure, user-friendly interface. It helps users select CPU/GPU resources, upload jobs, and generate SLURM job scripts without manually writing complex commands.

## Local database (Docker Compose)

1. Copy `.env.example` to `.env` (optional: change `POSTGRES_PASSWORD`).
2. Start Postgres 16 and Adminer: `docker compose up -d`
3. In `backend/.env`, set `DATABASE_URL` with the same user, password, port and database, for example
   `postgresql://unicompute:unicompute_secret@127.0.0.1:5432/unicompute?schema=public`
4. Start the backend. `GET /api/v1/health` should report `"database":"postgres"`, not `"memory"`.
5. Adminer: http://127.0.0.1:8080 (server `db`, credentials from `.env`).

Ports are bound to `127.0.0.1` only. These are local development credentials, not for any shared server.
