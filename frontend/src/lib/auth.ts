export type AuthUser = { id: string; name: string; email: string; institution: string; role: "ADMIN" | "RESEARCHER"; createdAt: string };
export type AuthField = "name" | "email" | "institution" | "password" | "confirmPassword";
export type AuthResult = { ok: true; destination: "/admin" | "/dashboard" } | { ok: false; message: string; errors?: Partial<Record<AuthField, string>>; expired?: boolean };
export const ACCESS_COOKIE = "uc_access";
export const REFRESH_COOKIE = "uc_refresh";
export const cookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/" });
export const dashboardFor = (role: AuthUser["role"]) => role === "ADMIN" ? "/admin" as const : "/dashboard" as const;

export function validateAuth(mode: "login" | "register", data: FormData): { ok: true; body: Record<string, string> } | Extract<AuthResult, { ok: false }> {
  const value = (key: string) => typeof data.get(key) === "string" ? String(data.get(key)) : "";
  const body: Record<string, string> = { email: value("email").trim().toLowerCase(), password: value("password") };
  const errors: Partial<Record<AuthField, string>> = {};
  // Reject privilege inputs even if the UI is bypassed. The backend must independently do so.
  if (["role", "adminCode", "invitationCode", "isAdmin"].some(key => data.has(key))) return { ok: false, message: "Admin registration is unavailable. Sign in with an existing authorized account." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email) || body.email.length > 254) errors.email = "Enter a valid email address.";
  if (!body.password) errors.password = "Enter your password.";
  else if (body.password.length > 128) errors.password = "Use 128 characters or fewer.";
  if (mode === "register") {
    body.name = value("name").trim();
    body.institution = value("institution").trim();
    if (!body.name || body.name.length > 100) errors.name = "Enter your full name (up to 100 characters).";
    if (!body.institution || body.institution.length > 160) errors.institution = "Enter your institution (up to 160 characters).";
    if (body.password.length < 8) errors.password = "Use at least 8 characters.";
    if (!value("confirmPassword") || body.password !== value("confirmPassword")) errors.confirmPassword = "Passwords do not match.";
  }
  return Object.keys(errors).length ? { ok: false, message: "Please check the highlighted fields.", errors } : { ok: true, body };
}
