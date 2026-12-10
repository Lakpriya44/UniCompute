"use client";

import { useSearchParams } from "next/navigation";
import { useState, useTransition, useSyncExternalStore } from "react";
import { ArrowRight, Eye, EyeOff, Info } from "lucide-react";
import { authenticate } from "@/app/login/actions";
import { validateAuth, type AuthField } from "@/lib/auth";
import styles from "@/styles/auth.module.css";

const subscribeHydration = () => () => {};
const clientHydrated = () => true;
const serverHydrated = () => false;

export default function AuthForm({ mode, registrationEnabled = false }: { mode: "login" | "register"; registrationEnabled?: boolean }) {
  const registering = mode === "register";
  const params = useSearchParams();
  const hydrated = useSyncExternalStore(subscribeHydration, clientHydrated, serverHydrated);
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Partial<Record<AuthField, string>>>({});
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [notice, setNotice] = useState("");

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const validation = validateAuth(mode, data);
    setErrors({}); setNotice("");
    if (!validation.ok) {
      setErrors(validation.errors ?? {});
      const first = Object.keys(validation.errors ?? {})[0];
      if (first) form.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
      else setNotice(validation.message);
      return;
    }
    startTransition(async () => {
      try {
        const run = () => authenticate(mode, data);
        const result = navigator.locks ? await navigator.locks.request("unicompute-session", run) : await run();
        if (!result.ok) { setErrors(result.errors ?? {}); setNotice(result.errors ? "" : result.message); return; }
        form.reset();
        // A fresh document prevents cached authenticated screens surviving account switches.
        window.location.replace(result.destination);
      } catch { setNotice("Unable to reach the account service. Please try again."); }
    });
  }

  function feedback(field: AuthField) {
    return errors[field] ? <span id={`${mode}-${field}-error`} className={styles.fieldError}>{errors[field]}</span> : null;
  }
  const blocked = !hydrated || pending || (registering && !registrationEnabled);
  return <>
    {registering && !registrationEnabled && <div className={styles.demoNotice} role="status"><Info size={16} /><p>Registration is temporarily unavailable. Contact your university administrator to request an account.</p></div>}
    {!registering && params.has("expired") && <p role="status" className={styles.loginNote}>Your session has ended. Please sign in again.</p>}
    {!registering && params.get("logout") === "local" && <p role="status" className={styles.loginNote}>You are signed out of this browser. The account service was unavailable, so server session revocation could not be confirmed.</p>}
    <form method="post" noValidate onSubmit={submit} onInput={event => {
      if (event.target instanceof HTMLInputElement) {
        const field = event.target.name as AuthField;
        setErrors(previous => ({ ...previous, [field]: undefined, ...(field === "password" ? { confirmPassword: undefined } : {}) }));
        setNotice("");
      }
    }} className={styles.form} aria-busy={pending}>
      {registering && <div className={styles.field}>
        <label htmlFor="register-name">Full name</label>
        <input id="register-name" name="name" autoComplete="name" placeholder="Alex Morgan" maxLength={100} required disabled={blocked} aria-invalid={!!errors.name} aria-describedby={errors.name ? "register-name-error" : undefined} />
        {feedback("name")}
      </div>}
      <div className={styles.field}>
        <label htmlFor={`${mode}-email`}>Email address</label>
        <input id={`${mode}-email`} name="email" type="email" autoComplete={registering ? "email" : "username"} placeholder="you@university.edu" maxLength={254} required disabled={blocked} spellCheck={false} autoCapitalize="none" aria-invalid={!!errors.email} aria-describedby={errors.email ? `${mode}-email-error` : undefined} />
        {feedback("email")}
      </div>
      {registering && <div className={styles.field}>
        <label htmlFor="register-institution">University or institution</label>
        <input id="register-institution" name="institution" autoComplete="organization" placeholder="Your university" maxLength={160} required disabled={blocked} aria-invalid={!!errors.institution} aria-describedby={errors.institution ? "register-institution-error" : undefined} />
        {feedback("institution")}
      </div>}
      <div className={styles.field}>
        <label htmlFor={`${mode}-password`}>Password</label>
        <div className={styles.passwordInput}>
          <input id={`${mode}-password`} name="password" type={showPassword ? "text" : "password"} autoComplete={registering ? "new-password" : "current-password"} placeholder={registering ? "Create a password" : "Enter your password"} required disabled={blocked} maxLength={128} minLength={registering ? 8 : undefined} aria-invalid={!!errors.password} aria-describedby={errors.password ? `${mode}-password-error` : registering ? "register-password-hint" : undefined} />
          <button type="button" disabled={blocked} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </div>
        {feedback("password")}
        {registering && <small id="register-password-hint">Use 8–128 characters.</small>}
      </div>
      {registering && <div className={styles.field}>
        <label htmlFor="register-confirmPassword">Confirm password</label>
        <div className={styles.passwordInput}>
          <input id="register-confirmPassword" name="confirmPassword" type={showConfirmation ? "text" : "password"} autoComplete="new-password" placeholder="Re-enter your password" required disabled={blocked} maxLength={128} aria-invalid={!!errors.confirmPassword} aria-describedby={errors.confirmPassword ? "register-confirmPassword-error" : undefined} />
          <button type="button" disabled={blocked} aria-label={showConfirmation ? "Hide confirmation password" : "Show confirmation password"} aria-pressed={showConfirmation} onClick={() => setShowConfirmation(value => !value)}>{showConfirmation ? <EyeOff size={18} /> : <Eye size={18} />}</button>
        </div>
        {feedback("confirmPassword")}
      </div>}
      {Object.values(errors).some(Boolean) && <p role="alert" className={styles.errorSummary}>Please check the highlighted fields.</p>}
      {notice && <p role="alert" className={styles.errorSummary}>{notice}</p>}
      <button type="submit" disabled={blocked} className={styles.submit}>{!hydrated ? "Loading form…" : pending ? (registering ? "Creating account…" : "Signing in…") : registering ? "Create account" : "Sign in"}<ArrowRight size={17} /></button>
    </form>
    <p className={styles.loginNote}>{registering ? "Administrator registration is not available. Contact your university administrator for access." : "Researchers and authorized administrators use the same sign-in."}</p>
  </>;
}
