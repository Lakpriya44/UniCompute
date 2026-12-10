# Authentication integration

## Implemented

The root URL is the public lavender landing page; /landing remains an alias.
The existing researcher dashboard is now /dashboard. Existing administrators
reach /admin. Login no longer accepts a requested role or development credentials.

Next Server Actions call the actual NestJS API:

| Endpoint | Request / result |
| --- | --- |
| POST /auth/register | name, email, institution, password → accessToken, refreshToken, tokenType, expiresIn, user |
| POST /auth/login | email, password → same token response |
| GET /users/me | Bearer access token → id, name, email, institution, role, createdAt |
| POST /auth/refresh | refreshToken → rotated tokens |
| POST /auth/logout | refreshToken → 204 |

Tokens are HttpOnly, SameSite=Lax cookies, Secure in production. Access lifetime
uses expiresIn; refresh-cookie retention is capped at seven days, with backend
expiration authoritative. No token, password, invitation secret, or trusted role
is put in localStorage. Next's Server Action origin checks protect mutations.

The proxy validates protected page requests against /users/me. The client
revalidates identity on navigation, focus, and every minute. Expired access
redirects through /session for refresh-token rotation. Browser Web Locks serialize
session mutations across tabs where supported. Older browsers without Web Locks
can require a new sign-in if concurrent tabs race a single-use refresh token.
Logout clears cookies even when remote revocation fails and reports that failure.
Server Actions validate their own inputs/session; proxy checks are not their
authorization boundary. Backend guards remain authoritative.

Job, credit, scheduler, and admin-management data remain the existing browser
simulation. They have not been connected to real backend operations.

## Registration security prerequisite

Registration is disabled by default. Only set server-side
AUTH_REGISTRATION_ENABLED=true after the backend operator confirms ADMIN_EMAILS
is empty (or the registration vulnerability below has been fixed).
An empty allowlist makes the current backend register RESEARCHER accounts.
This frontend flag cannot secure direct requests to an unsafe backend.
Unexpected ADMIN registration responses are denied a frontend session and their
refresh token is revoked; that check cannot undo an account already created.

Existing authorized admins can sign in. There is deliberately no invitation-code
form or frontend admin secret because the backend cannot verify one.

## Backend changes still needed — not implemented

1. In src/auth/auth.service.ts, public register currently grants ADMIN solely
   when the submitted email appears in ADMIN_EMAILS. Email ownership is not
   verified. Anyone knowing an allowlisted, unregistered address can claim it.
   Make normal register always assign RESEARCHER. Add a separate admin-register
   endpoint/DTO that verifies a server-only invitation secret before creating an
   ADMIN, rejecting missing/invalid codes. Never use a browser role to authorize.
   The smallest version can use a strong server environment secret and constant
   time comparison, without a schema change. Single-use, expiring invitations
   require durable invitation records and atomic redemption.
2. Logout revokes refresh tokens only. An already-issued access JWT remains valid
   until expiration (normally 15 minutes). Immediate JWT revocation needs a
   server-side session/revocation check in JwtAuthGuard. The frontend discards its
   access cookie, but cannot invalidate copied JWTs.
3. This checkout lacks files required to boot/build the full backend:
   tsconfig.json, tsconfig.build.json, src/prisma/prisma.module.ts,
   src/resources/resources.module.ts, src/jobs/dto/create-job.dto.ts,
   src/jobs/dto/job-response.dto.ts, src/scheduler/scheduler.port.ts, and
   src/scheduler/mock-scheduler.adapter.ts. Restore the project's original
   implementations/configurations; none were fabricated or modified here.

## Local setup

For this incomplete checkout, local settings are saved in frontend/.env.local.
In VS Code, run npm run dev:auth in one frontend terminal, and npm run dev in
another. Keep both running. Open the Local URL printed by Next (normally port
3000). Registration then uses the isolated account service, with ADMIN_EMAILS
forced empty. Accounts are temporary and disappear when that service restarts.
This is the supported local verification setup, not the full application backend.

Frontend (PowerShell, from frontend):

```powershell
npm ci
$env:BACKEND_API_URL='http://localhost:43100/api/v1'
# Enable ONLY after the backend registration prerequisite above is satisfied:
$env:AUTH_REGISTRATION_ENABLED='true'
npm run dev
```

Open http://localhost:3000. Alternatively set BACKEND_API_URL and the registration
flag in frontend/.env.local. Neither variable needs a NEXT_PUBLIC_ prefix.
Production requires HTTPS: npm run build, then npm start.

Full backend (after restoring the missing files, from backend):

```powershell
npm ci
# Configure the existing .env for your PostgreSQL database and a strong JWT_SECRET.
$env:PORT='43100'
# Keep ADMIN_EMAILS empty before enabling public registration.
npm run prisma:generate
npm run start:dev
```

Provision the database using the project's approved migration process; no
database/schema changes were made here. The current backend can fall back to
memory if PostgreSQL is unavailable, losing accounts on backend restart.
On this Windows machine ports 3955–4454 are reserved, including default port
4000; use an available port such as 43100.

## Reproducible isolated verification

Because AppModule cannot boot, tests use the unchanged AuthModule, UsersModule,
WalletModule, PrismaService, password implementation, validation pipe, JWT guard,
and role guard. A test-only module supplies the missing dependency wiring and a
guarded admin probe. A random-password existing admin is provisioned directly in
the isolated memory store. This is not an admin invitation implementation.

Terminal 1, from frontend:

```powershell
node tests/serve-auth-backend.cjs
```

Terminal 2, from frontend:

```powershell
$env:BACKEND_API_URL='http://127.0.0.1:43100/api/v1'
$env:AUTH_REGISTRATION_ENABLED='true'
$env:NEXT_DIST_DIR='.next-auth-test'
npm run dev -- --port 3100
```

Terminal 3:

```powershell
npm test
node --test tests/auth-backend.test.cjs
npm run typecheck
npm run lint
$env:NEXT_DIST_DIR='.next-auth-build'
npm run build
```

The fixture uses an unreachable database URL and checks memory mode before
provisioning accounts. Test admin credentials are generated in ignored
.test-build/e2e-account.json. Do not deploy the fixture.

## Observed results (December 6, 2026)

- 36 frontend tests passed: 22 existing scheduler regressions and 14 auth tests.
- Seven HTTP contract/security tests passed against actual isolated NestJS modules.
- Browser checks at localhost:3100 passed: landing page; normal registration;
  sign-in; verified profile; dashboard reload; expired access renewal; user
  redirected away from /admin; logout and subsequent dashboard rejection;
  duplicate email; incorrect password; existing authorized admin sign-in, correct
  identity/dashboard, reload/renewal, and logout.
- Landing inspected at desktop and 390px mobile size; mobile had no horizontal
  page overflow. Mobile admin navigation and sign-out were exercised.
- Server-unavailable registration message was observed while the test service was
  unavailable. Unit tests cover throttling, malformed responses, and outage logout.
- Invalid privilege/invitation fields were rejected by the API; no valid admin
  invitation flow exists and none is claimed tested.
- Final type checking, lint, all 36 frontend tests, and production build passed.
  The final build used npm run build -- --webpack after a Turbopack rerun stalled;
  an earlier Turbopack production build also passed.

These are isolated memory-backed integration results, not a full-backend or
PostgreSQL deployment test. The original backend test suite cannot run as shipped
because its referenced configuration and modules are missing.

## Files changed for this task

- Routing: src/app/page.tsx, src/app/dashboard/page.tsx, src/app/landing/page.tsx,
  src/app/register/page.tsx, src/app/session/page.tsx, src/app/not-found.tsx,
  src/proxy.ts.
- Authentication: src/app/login/actions.ts, src/lib/auth.ts, src/lib/auth-api.ts,
  src/components/AuthForm.tsx, AuthPage.tsx, AuthProvider.tsx, LogoutButton.tsx.
- Integration/copy: src/components/SiteLayout.tsx, AppShell.tsx, Sidebar.tsx,
  AdminShell.tsx, AdminDashboard.tsx, Profile.tsx, src/app/docs/page.tsx.
- Styling: src/styles/landing.module.css, src/styles/auth.module.css.
- Checks/config/docs: tests/login.test.cjs, tests/auth-backend.test.cjs,
  tests/serve-auth-backend.cjs, next.config.ts, eslint.config.mjs, .gitignore,
  docs/FRONTEND.md, docs/AUTHENTICATION.md.

Other pre-existing uncommitted work was retained. No backend files, database
schema, or dependency manifests were edited by this task.
