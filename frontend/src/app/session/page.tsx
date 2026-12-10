"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { restoreSession } from "@/app/login/actions";
import styles from "@/styles/auth.module.css";

export default function SessionPage() {
  const params = useSearchParams();
  const [message, setMessage] = useState("Restoring your session…");
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const next = params.get("next");
  useEffect(() => {
    let active = true;
    const restore = async () => {
      if (!active) return;
      const result = await restoreSession();
      if (!active) return;
      if (result.ok) {
        const allowed = /^\/(dashboard|admin|jobs|resources|credits|analytics|notifications|profile|files|docs|support)(\/|\?|$)/;
        window.location.replace(next && allowed.test(next) && !next.includes("\\") ? next : result.destination);
      } else if (result.expired) window.location.replace("/login?expired=1");
      else { setMessage(result.message); setFailed(true); }
    };
    const work = navigator.locks ? navigator.locks.request("unicompute-session", restore) : restore();
    void work.catch(() => { if (active) { setMessage("Unable to restore your session. Please try again."); setFailed(true); } });
    return () => { active = false; };
  }, [next, attempt]);
  return <main className={styles.page} style={{ display: "grid", placeContent: "center", padding: 24, textAlign: "center" }}><h1>UniCompute</h1><p role="status">{message}</p>{failed && <button className={styles.submit} onClick={() => { setFailed(false); setMessage("Restoring your session…"); setAttempt(value => value + 1); }}>Try again</button>}<Link href="/login" style={{ marginTop: 24 }}>Return to sign in</Link></main>;
}
