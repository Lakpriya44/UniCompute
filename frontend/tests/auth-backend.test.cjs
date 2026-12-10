// Run after: node tests/serve-auth-backend.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const base = "http://127.0.0.1:43100/api/v1";
const body = () => ({ name: "API Researcher", email: randomUUID() + "@integration.test", institution: "Test University", password: randomUUID() });
async function api(route, method = "GET", input, token) {
  const response = await fetch(base + route, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: input ? JSON.stringify(input) : undefined, signal: AbortSignal.timeout(10000) });
  return { status: response.status, data: response.status === 204 ? null : await response.json() };
}
test("real backend registers a RESEARCHER and authenticates credentials", async () => {
  const input = body();
  const registered = await api("/auth/register", "POST", input);
  assert.equal(registered.status, 201); assert.equal(registered.data.user.role, "RESEARCHER");
  assert.equal("passwordHash" in registered.data.user, false);
  const login = await api("/auth/login", "POST", { email: input.email, password: input.password });
  assert.equal(login.status, 200);
  const me = await api("/users/me", "GET", undefined, login.data.accessToken);
  assert.equal(me.status, 200); assert.equal(me.data.email, input.email);
});
test("real backend rejects duplicate email and incorrect password", async () => {
  const input = body();
  await api("/auth/register", "POST", input);
  assert.equal((await api("/auth/register", "POST", { ...input, email: input.email.toUpperCase() })).status, 409);
  assert.equal((await api("/auth/login", "POST", { email: input.email, password: "incorrect" })).status, 401);
});
test("real backend rejects browser-supplied roles and unsupported invitation fields", async () => {
  for (const extra of [{ role: "ADMIN" }, { isAdmin: true }, { invitationCode: "invalid" }, { adminCode: "invalid" }]) assert.equal((await api("/auth/register", "POST", { ...body(), ...extra })).status, 400);
});
test("researchers cannot promote themselves, forge JWT roles, or pass the actual admin guard", async () => {
  const registered = await api("/auth/register", "POST", body());
  const token = registered.data.accessToken;
  assert.equal((await api("/admin-probe", "GET", undefined, token)).status, 403);
  assert.equal((await api("/users/me", "PATCH", { role: "ADMIN" }, token)).status, 400);
  const parts = token.split(".");
  const claims = JSON.parse(Buffer.from(parts[1], "base64url"));
  parts[1] = Buffer.from(JSON.stringify({ ...claims, role: "ADMIN" })).toString("base64url");
  assert.equal((await api("/admin-probe", "GET", undefined, parts.join("."))).status, 401);
  assert.equal((await api("/users/me", "GET", undefined, token)).data.role, "RESEARCHER");
});
test("an existing authorized administrator passes the actual admin guard", async () => {
  const account = JSON.parse(fs.readFileSync(path.join(__dirname, "../.test-build/e2e-account.json"), "utf8"));
  const login = await api("/auth/login", "POST", account);
  assert.equal(login.status, 200); assert.equal(login.data.user.role, "ADMIN");
  assert.equal((await api("/admin-probe", "GET", undefined, login.data.accessToken)).status, 200);
});
test("refresh tokens rotate and logout revokes them", async () => {
  const initial = await api("/auth/register", "POST", body());
  const refreshed = await api("/auth/refresh", "POST", { refreshToken: initial.data.refreshToken });
  assert.equal(refreshed.status, 200); assert.notEqual(refreshed.data.refreshToken, initial.data.refreshToken);
  assert.equal((await api("/auth/refresh", "POST", { refreshToken: initial.data.refreshToken })).status, 401);
  assert.equal((await api("/auth/logout", "POST", { refreshToken: refreshed.data.refreshToken })).status, 204);
  assert.equal((await api("/auth/refresh", "POST", { refreshToken: refreshed.data.refreshToken })).status, 401);
  // Existing backend limitation: logout does not revoke an issued access JWT.
  assert.equal((await api("/users/me", "GET", undefined, refreshed.data.accessToken)).status, 200);
});
test("protected backend endpoints reject unauthenticated and invalid-token requests", async () => {
  assert.equal((await api("/users/me")).status, 401);
  assert.equal((await api("/admin-probe")).status, 401);
  assert.equal((await api("/users/me", "GET", undefined, "invalid")).status, 401);
});
