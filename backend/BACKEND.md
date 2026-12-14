# UniCompute backend

NestJS 10 + Prisma + PostgreSQL. Base URL: `http://localhost:4000/api/v1`.
Every route needs `Authorization: Bearer <accessToken>` unless marked **public**.

## Setup

```bash
docker compose up -d                     # from repo root: PostgreSQL 16 + Adminer (see "Run with Postgres")
cd backend
cp .env.example .env                     # then edit (set JWT_SECRET!)
npm install                              # from repo root: npm install
npx prisma migrate dev                   # applies prisma/migrations (first time on an old dev DB: npx prisma migrate reset)
npm run backend:dev                      # from repo root
npm run backend:test                     # 58 tests, no database or network needed
```
Without a reachable PostgreSQL the server falls back to an in-memory store (dev/tests only; data is lost on restart; `/health` shows `"database":"memory"`).

## Run with Postgres

1. From the repository root: copy `.env.example` to `.env`, then run `docker compose up -d`.
   Defaults: user `unicompute`, password `unicompute_secret`, database `unicompute`, port `5432` (bound to 127.0.0.1).
2. In `backend/.env`, `DATABASE_URL` must use the same values:
   `postgresql://unicompute:unicompute_secret@127.0.0.1:5432/unicompute?schema=public`
3. From `backend/`: `npx prisma generate`, then `npx prisma migrate dev` (or `npx prisma db push` for a quick local schema).
4. Start the backend and open `/api/v1/health`. It must show `"database":"postgres"`; `"memory"` means Postgres was not reached.
5. Create the first admin: `npm run create-admin -- --email <email> --name "<name>" --institution "<institution>"`.
6. Adminer: http://127.0.0.1:8080 (server `db`).

If you created the Postgres volume earlier with other credentials, Postgres keeps the old user.
Remove the `unicompute_postgres_data` volume (Docker Desktop, Volumes tab) and start again. This deletes local data only.
`npm test` never needs Postgres: tests use the in-memory store.

## Endpoints

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/health` | public | status, database and scheduler mode |
| POST | `/auth/register` | public | `{name,email,institution,password}` → tokens + user, grants starter credits |
| POST | `/auth/login` | public | `{email,password}` → tokens + user |
| POST | `/auth/refresh` | public | `{refreshToken}` → new tokens (refresh tokens are single-use) |
| POST | `/auth/logout` | public | `{refreshToken}` → 204, revokes it |
| GET/PATCH | `/users/me` | user | profile (`name`, `institution`) |
| GET | `/wallet` | user | `{credits:{available,reserved,consumed,granted,starter}, grants[]}` |
| GET | `/wallet/packages` | user | purchasable packages |
| POST | `/wallet/demo-topup` | user | `{amount: 100\|250\|500}`; only if `ENABLE_DEMO_TOPUP=true` |
| POST | `/jobs` | user | submit; **402** if credits are insufficient |
| GET | `/jobs`, `/jobs/:id` | user | own jobs only (others' IDs return 404) |
| GET | `/jobs/:id/results` | user | log/output references for own job (`available:false` with a reason in mock mode, before the job starts, or without `SLURM_OUTPUT_DIR`) |
| POST | `/jobs/:id/cancel` | user | cancel Pending/Running |
| GET | `/resources/availability` | user | cluster CPU/GPU/RAM + queue counts |
| GET | `/payments` | user | own payment history |
| POST | `/payments/stripe/checkout` | user | `{credits}` → `{checkoutUrl}` |
| POST | `/payments/paypal/order` | user | `{credits}` → `{orderId, approvalUrl}` |
| POST | `/payments/paypal/capture` | user | `{orderId}` after PayPal redirects back |
| POST | `/payments/stripe/webhook` | public (Stripe signature) | credits the wallet |
| POST | `/payments/paypal/webhook` | public (PayPal signature) | captures/credits the wallet |
| GET | `/admin/users`, `/admin/jobs` | ADMIN | all users (with balances) / all jobs |
| POST | `/admin/users/:id/grants` | ADMIN | `{amount, note?}` |
| PATCH | `/admin/users/:id/role` | ADMIN | `{role:"RESEARCHER"\|"ADMIN"}` |

## How credits work
`available = granted − reserved (estimates of Pending/Running jobs) − consumed (charged credits)`.
It is derived from grants and jobs, so it cannot drift. The check-and-reserve in `POST /jobs` runs under a per-user lock.
Purchased credits are added as a grant with a unique `paymentId`, so a repeated webhook can never credit twice.

## Payments
* **Stripe**: set `STRIPE_SECRET_KEY`; create a webhook endpoint for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired` pointing at `/api/v1/payments/stripe/webhook`; put its signing secret in `STRIPE_WEBHOOK_SECRET`. Local testing: `stripe listen --forward-to localhost:4000/api/v1/payments/stripe/webhook`.
* **PayPal**: set `PAYPAL_CLIENT_ID/SECRET` (+ `PAYPAL_ENV=live` for production) and a webhook (`CHECKOUT.ORDER.APPROVED`, `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DENIED`) → `PAYPAL_WEBHOOK_ID`. The backend captures the order itself and verifies amount and currency before crediting.
* Packages/prices: `src/wallet/credit-packages.ts` (default 100/250/500 credits = 5/11/20 in `PAYMENT_CURRENCY`).
* The server never trusts the browser: price comes from the package table, and webhook amounts are compared with what was charged.

## Real Slurm (SCHEDULER_MODE=slurm)
The backend SSHes to the cluster login node and runs `sbatch`, `squeue`, `sacct`, `scancel`, `scontrol`. Needs an account that can submit jobs. Set `SLURM_SSH_*` (pin the host key with `SLURM_SSH_HOST_KEY_SHA256`).
* Jobs run `SLURM_WRAP_COMMAND` (there is no script/file upload yet). Wall time, CPUs, memory and GPUs come from the form.
* Set `SLURM_OUTPUT_DIR` (an existing absolute directory on the shared filesystem) to have each job write `unicompute-<jobid>.out` / `.err` there. `GET /jobs/:id/results` then returns those paths once the job has started. Only paths are returned; file contents are not read or served.
* **Billing is by actual use**: `estimate × elapsed / requested wall time` for every end state (a job that finishes in 1 minute of a 60-minute request is charged ~1/60). The mock keeps its fixed 100% / 50% rules.
* `sacct` is only needed to read finished jobs; without accounting enabled, finished jobs read as "lost" and are failed with credits released.
* SSH problems never mark jobs failed: the last known state is kept until the scheduler answers again.

## Security notes
JWT access tokens (15 min) + rotating hashed refresh tokens, scrypt password hashing, global auth guard (deny by default), role guard, request validation with unknown fields rejected, rate limits on auth routes (10/min/IP) and 120/min globally, helmet headers, production refuses to start without a strong `JWT_SECRET`.

## Known limits
* Locks are per process. Running several backend instances needs a DB-level lock around job submission (e.g. `pg_advisory_xact_lock`).
* No e-mail verification or password reset yet; no refund flow; no file storage.
* PostgreSQL itself was not available in the build sandbox, so SQL paths were exercised through the in-memory store; run the test suite and one manual round-trip against your Postgres once.
