"use server";

import { cookies } from "next/headers";
import { AuthApiError, backend, readUser, readTokens } from "../../lib/auth-api";
import { ACCESS_COOKIE, REFRESH_COOKIE, cookieOptions, dashboardFor, validateAuth, type AuthResult } from "../../lib/auth";

async function saveSession(tokens: ReturnType<typeof readTokens>) {
  const jar = await cookies();
  jar.set(ACCESS_COOKIE, tokens.accessToken, { ...cookieOptions(), maxAge: tokens.expiresIn });
  // Backend expiration remains authoritative; this is a browser retention cap.
  jar.set(REFRESH_COOKIE, tokens.refreshToken, { ...cookieOptions(), maxAge: 7 * 86400 });
}

async function clearSession() {
  const jar = await cookies();
  for (const name of [ACCESS_COOKIE, REFRESH_COOKIE]) jar.set(name, "", { ...cookieOptions(), maxAge: 0 });
}

function failure(error: unknown): AuthResult {
  return { ok: false, message: error instanceof AuthApiError ? error.message : "Unable to reach the account service. Please try again." };
}

export async function authenticate(mode: "login" | "register", data: FormData): Promise<AuthResult> {
  if (mode !== "login" && mode !== "register") return { ok: false, message: "Invalid account action." };
  const input = validateAuth(mode, data);
  if (!input.ok) return input;
  if (mode === "register" && process.env.AUTH_REGISTRATION_ENABLED !== "true") {
    return { ok: false, message: "Registration is temporarily unavailable. Contact your university administrator to request an account." };
  }
  try {
    const tokens = readTokens(await backend(`/auth/${mode}`, { method: "POST", body: JSON.stringify(input.body) }));
    const user = await readUser(tokens.accessToken);
    if (mode === "register" && user.role !== "RESEARCHER") {
      await backend("/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken: tokens.refreshToken }) });
      return { ok: false, message: "Registration returned an unexpected account role. Contact your administrator; sign-in was not completed." };
    }
    await saveSession(tokens);
    return { ok: true, destination: dashboardFor(user.role) };
  } catch (error) { return failure(error); }
}

export async function currentUser() {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token) return { user: null, unavailable: false };
  try { return { user: await readUser(token), unavailable: false }; }
  catch (error) { return { user: null, unavailable: !(error instanceof AuthApiError && error.status === 401) }; }
}

/** Called under a browser Web Lock so tabs cannot race single-use refresh tokens. */
export async function restoreSession(): Promise<AuthResult> {
  const existing = await currentUser();
  if (existing.user) return { ok: true, destination: dashboardFor(existing.user.role) };
  if (existing.unavailable) return { ok: false, message: "The account service is unavailable. Please try again." };
  const refreshToken = (await cookies()).get(REFRESH_COOKIE)?.value;
  if (!refreshToken) return { ok: false, message: "Your session has ended. Please sign in again.", expired: true };
  try {
    const tokens = readTokens(await backend("/auth/refresh", { method: "POST", body: JSON.stringify({ refreshToken }) }));
    // Persist rotation before the profile lookup so a transient lookup failure
    // does not leave the browser holding a refresh token that was already spent.
    await saveSession(tokens);
    const user = await readUser(tokens.accessToken);
    return { ok: true, destination: dashboardFor(user.role) };
  } catch (error) {
    if (error instanceof AuthApiError && error.status === 401) {
      await clearSession();
      return { ok: false, message: "Your session has expired. Please sign in again.", expired: true };
    }
    return failure(error);
  }
}

export async function logout(): Promise<{ revoked: boolean }> {
  const refreshToken = (await cookies()).get(REFRESH_COOKIE)?.value;
  let revoked = true;
  try {
    if (refreshToken) await backend("/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken }) });
  } catch { revoked = false; }
  finally { await clearSession(); }
  return { revoked };
}
