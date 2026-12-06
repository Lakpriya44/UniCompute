"use client";
import { useState } from "react";
import { LogOut } from "lucide-react";
import { logout } from "@/app/login/actions";

export default function LogoutButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  return <><button className="logout-button" disabled={pending} onClick={async () => {
    setPending(true); setError("");
    try {
      const run = () => logout();
      const result = navigator.locks ? await navigator.locks.request("unicompute-session", run) : await run();
      window.location.replace(result.revoked ? "/login" : "/login?logout=local");
    } catch { setError("Unable to sign out. Please try again."); setPending(false); }
  }}><LogOut size={19} /><span>{pending ? "Signing out…" : "Sign out"}</span></button>{error && <p role="alert">{error}</p>}</>;
}
