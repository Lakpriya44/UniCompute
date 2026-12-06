const { test, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const originalLoad = Module._load;
const originalFetch = global.fetch;
let jar = new Map();
const cookieStore = {
  get: name => jar.get(name),
  set: (name, value, options) => { if (options.maxAge === 0) jar.delete(name); else jar.set(name, { value, ...options }); },
};
Module._load = function (name, ...args) {
  if (name === "server-only") return {};
  if (name === "next/headers") return { cookies: async () => cookieStore };
  return originalLoad.call(this, name, ...args);
};
const { authenticate, restoreSession, currentUser, logout } = require("../.test-build/app/login/actions.js");
Module._load = originalLoad;
const { validateAuth } = require("../.test-build/lib/auth.js");
const user = { id: "u1", name: "Researcher", email: "researcher@example.edu", institution: "University", role: "RESEARCHER", createdAt: "2026-01-01" };
const tokens = { accessToken: "opaque-access", refreshToken: "opaque-refresh", tokenType: "Bearer", expiresIn: 900, user };
const form = extra => { const data = new FormData(); for (const [key, value] of Object.entries({ email: user.email, password: "test-password-123", ...extra })) data.set(key, value); return data; };
const registration = extra => form({ name: user.name, institution: user.institution, confirmPassword: "test-password-123", ...extra });
const response = (data, status = 200) => new Response(status === 204 ? null : JSON.stringify(data), { status });
let calls;
beforeEach(() => {
  jar = new Map(); calls = [];
  process.env.AUTH_REGISTRATION_ENABLED = "true";
  global.fetch = async (url, options) => {
    calls.push({ url, ...options });
    return response(url.endsWith("/users/me") ? user : tokens);
  };
});
after(() => { global.fetch = originalFetch; delete process.env.AUTH_REGISTRATION_ENABLED; });

test("login sends only the actual backend fields, validates identity, and sets HttpOnly cookies", async () => {
  const result = await authenticate("login", form({ email: "  RESEARCHER@EXAMPLE.EDU  " }));
  assert.deepEqual(result, { ok: true, destination: "/dashboard" });
  assert.deepEqual(JSON.parse(calls[0].body), { email: user.email, password: "test-password-123" });
  assert.match(calls[0].url, /\/api\/v1\/auth\/login$/);
  assert.match(calls[1].url, /\/users\/me$/);
  assert.equal(calls[1].headers.Authorization, "Bearer opaque-access");
  assert.equal(calls[1].cache, "no-store");
  assert.equal(jar.get("uc_access").httpOnly, true);
  assert.equal(jar.get("uc_refresh").sameSite, "lax");
  assert.equal(JSON.stringify(result).includes("opaque"), false);
});
test("admin destination comes from users/me, never requested role or login response", async () => {
  global.fetch = async url => response(url.endsWith("/users/me") ? { ...user, role: "ADMIN" } : tokens);
  assert.equal((await authenticate("login", form())).destination, "/admin");
});
test("privilege fields are rejected before contacting the backend", async () => {
  for (const key of ["role", "adminCode", "invitationCode", "isAdmin"]) {
    assert.equal((await authenticate("register", registration({ [key]: "ADMIN" }))).ok, false);
    assert.equal((await authenticate("login", form({ [key]: "ADMIN" }))).ok, false);
  }
  assert.equal(calls.length, 0);
});
test("registration is disabled by default, including direct action invocation", async () => {
  delete process.env.AUTH_REGISTRATION_ENABLED;
  assert.equal((await authenticate("register", registration())).ok, false);
  assert.equal(calls.length, 0);
});
test("normal registration posts the documented four fields", async () => {
  assert.equal((await authenticate("register", registration())).destination, "/dashboard");
  assert.deepEqual(Object.keys(JSON.parse(calls[0].body)).sort(), ["email", "institution", "name", "password"]);
});
test("unexpected admin registration fails closed and revokes returned refresh token", async () => {
  global.fetch = async url => { calls.push(url); return response(url.endsWith("/users/me") ? { ...user, role: "ADMIN" } : tokens); };
  assert.equal((await authenticate("register", registration())).ok, false);
  assert.equal(jar.size, 0);
  assert.match(calls.at(-1), /auth\/logout$/);
});
test("incorrect password, duplicate email, throttling and server failures show useful errors", async () => {
  for (const [status, expected] of [[401, /Incorrect email or password/], [409, /already exists/], [429, /Too many/], [500, /unavailable/]]) {
    global.fetch = async () => response({ message: "internal details must not leak" }, status);
    const result = await authenticate("login", form());
    assert.equal(result.ok, false); assert.match(result.message, expected); assert.equal(jar.size, 0);
  }
});
test("invalid and overlong input never reaches the API", async () => {
  for (const extra of [{ email: "invalid" }, { password: "" }, { password: "a".repeat(129) }, { name: " " }, { institution: " " }, { confirmPassword: "different" }]) assert.equal((await authenticate("register", registration(extra))).ok, false);
  assert.equal(calls.length, 0);
  assert.equal(validateAuth("register", registration({ password: "short", confirmPassword: "short" })).ok, false);
});
test("malformed token or unrecognized backend role cannot establish a session", async () => {
  global.fetch = async () => response({});
  assert.equal((await authenticate("login", form())).ok, false);
  global.fetch = async url => response(url.endsWith("/users/me") ? { ...user, role: "SUPERUSER" } : tokens);
  assert.equal((await authenticate("login", form())).ok, false);
  assert.equal(jar.size, 0);
});
test("refresh uses existing access when valid and rotates an expired session", async () => {
  jar.set("uc_access", { value: "old-access" }); jar.set("uc_refresh", { value: "old-refresh" });
  assert.equal((await restoreSession()).destination, "/dashboard");
  assert.equal(calls.length, 1);
  calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, ...options });
    if (url.endsWith("/users/me")) return options.headers.Authorization === "Bearer old-access" ? response({}, 401) : response(user);
    return response(tokens);
  };
  assert.equal((await restoreSession()).ok, true);
  assert.deepEqual(JSON.parse(calls[1].body), { refreshToken: "old-refresh" });
  assert.equal(jar.get("uc_refresh").value, "opaque-refresh");
});
test("invalid refresh clears cookies but backend outages preserve them for retry", async () => {
  jar.set("uc_refresh", { value: "expired" });
  global.fetch = async () => response({}, 503);
  assert.equal((await restoreSession()).ok, false); assert.equal(jar.size, 1);
  global.fetch = async () => response({}, 401);
  assert.equal((await restoreSession()).expired, true); assert.equal(jar.size, 0);
});
test("logout revokes backend refresh token and clears the browser session", async () => {
  jar.set("uc_access", { value: "old-access" }); jar.set("uc_refresh", { value: "old-refresh" });
  global.fetch = async (url, options) => { calls.push({ url, ...options }); return response(null, 204); };
  assert.equal((await logout()).revoked, true);
  assert.deepEqual(JSON.parse(calls[0].body), { refreshToken: "old-refresh" });
  assert.equal(jar.size, 0); assert.equal((await currentUser()).user, null);
});
test("logout clears local session and reports failed remote revocation during an outage", async () => {
  jar.set("uc_refresh", { value: "old-refresh" });
  global.fetch = async () => { throw new Error("network down"); };
  assert.equal((await logout()).revoked, false); assert.equal(jar.size, 0);
});
test("production cookies require HTTPS", async () => {
  const original = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try { await authenticate("login", form()); assert.equal(jar.get("uc_access").secure, true); }
  finally { if (original === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = original; }
});
