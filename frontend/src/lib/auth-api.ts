import "server-only";
import type { AuthUser } from "./auth";

export class AuthApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function backend(path: string, options: RequestInit = {}): Promise<unknown> {
  const base = (process.env.BACKEND_API_URL || "http://localhost:4000/api/v1").replace(/\/+$/, "");
  const response = await fetch(`${base}${path}`, { ...options, cache: "no-store", signal: AbortSignal.timeout(10000), headers: { "Content-Type": "application/json", ...options.headers } });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const message = response.status === 401 ? "Incorrect email or password, or your session has expired."
      : response.status === 409 ? "An account with this email already exists. Please sign in."
      : response.status === 429 ? "Too many attempts. Please wait a minute and try again."
      : response.status === 400 && payload?.message ? (Array.isArray(payload.message) ? payload.message.join(" ") : String(payload.message))
      : "The account service is unavailable. Please try again shortly.";
    throw new AuthApiError(response.status, message);
  }
  return response.status === 204 ? null : response.json();
}

export async function readUser(accessToken: string): Promise<AuthUser> {
  const value = await backend("/users/me", { headers: { Authorization: `Bearer ${accessToken}` } });
  const user = value as AuthUser | null;
  if (!user || ![user.id, user.name, user.email, user.institution, user.createdAt].every(item => typeof item === "string") || !["ADMIN", "RESEARCHER"].includes(user.role)) throw new AuthApiError(502, "The account service returned an invalid profile.");
  return { id: user.id, name: user.name, email: user.email, institution: user.institution, role: user.role, createdAt: user.createdAt };
}

export function readTokens(value: unknown) {
  const tokens = value as { accessToken: string; refreshToken: string; tokenType: string; expiresIn: number } | null;
  if (!tokens || typeof tokens.accessToken !== "string" || !tokens.accessToken || typeof tokens.refreshToken !== "string" || !tokens.refreshToken || tokens.tokenType !== "Bearer" || !Number.isFinite(tokens.expiresIn) || tokens.expiresIn <= 0) throw new AuthApiError(502, "The account service returned an invalid session.");
  return tokens;
}
