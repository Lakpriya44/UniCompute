"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AlertCircle, ArrowLeft, ChevronRight, Cpu, FlaskConical, LayoutDashboard, ListTodo, Menu, Server, ShieldCheck, Users, X } from "lucide-react";
import { useHPC } from "./HPCProvider";
import { useAuth } from "./AuthProvider";
import LogoutButton from "./LogoutButton";
import styles from "@/styles/admin-shell.module.css";

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const user = useAuth();
  const { data, error, refresh } = useHPC();
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const isJob = pathname.startsWith("/admin/jobs/");

  useEffect(() => {
    if (!open) return;
    const trigger = menuButton.current;
    const focusable = () => Array.from(sidebar.current?.querySelectorAll<HTMLElement>("a[href], button") ?? []).filter(element => element.getClientRects().length);
    focusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key === "Tab") {
        const elements = focusable();
        const first = elements[0];
        const last = elements.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    const onResize = () => { if (window.innerWidth > 800) setOpen(false); };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      trigger?.focus({ preventScroll: true });
    };
  }, [open]);

  const close = () => setOpen(false);
  return <div className="app-container">
    <a href="#admin-content" className="skip-link">Skip to admin content</a>
    <aside ref={sidebar} id="admin-navigation" className={`sidebar ${open ? "is-open" : ""}`} aria-label="Admin navigation">
      <Link href="/admin" className="sidebar-logo" onClick={close}><Cpu size={31} /><div><h2>UniCompute</h2><small>ADMIN CONSOLE</small></div></Link>
      <button type="button" className="icon-button menu-toggle sidebar-close" onClick={close} aria-label="Close admin navigation"><X size={18} /></button>
      <div className={styles.consoleLabel}><ShieldCheck size={14} /> Administration</div>
      <nav aria-label="Administration">
        <div><p className="nav-label">ADMINISTRATION</p>
          <Link href="/admin" className={`menu-link ${!isJob ? "active" : ""}`} aria-current={!isJob ? "page" : undefined} onClick={close}><LayoutDashboard size={19} /><span>Overview</span></Link>
          <Link href="/admin#admin-jobs" className={`menu-link ${isJob ? "active" : ""}`} aria-current={isJob ? "location" : undefined} onClick={close}><ListTodo size={19} /><span>Job management</span></Link>
          <Link href="/admin#admin-resources" className="menu-link" onClick={close}><Server size={19} /><span>Cluster resources</span></Link>
          <Link href="/admin#admin-researcher" className="menu-link" onClick={close}><Users size={19} /><span>Researcher & credits</span></Link>
        </div>
      </nav>
      <div className="sidebar-bottom">
        <div className="cluster-status"><p><span className="dot" />Mock HPC Cluster</p><small>Admin preview · Local data</small></div>
        <Link href="/dashboard" className={`menu-link ${styles.workspaceLink}`} onClick={close}><ArrowLeft size={18} /><span>Researcher workspace</span></Link>
        <LogoutButton />
      </div>
    </aside>
    <button type="button" className={`mobile-backdrop ${open ? "is-open" : ""}`} onClick={close} aria-label="Dismiss admin navigation" tabIndex={-1} />
    <div className="workspace" inert={open}>
      <header className="topbar">
        <button type="button" ref={menuButton} className="icon-button menu-toggle" aria-label="Open admin navigation" aria-controls="admin-navigation" aria-expanded={open} onClick={() => setOpen(true)}><Menu size={18} /></button>
        <div className="breadcrumb"><span>Administration</span><ChevronRight size={12} /><strong>{isJob ? "Job Details" : "Admin Dashboard"}</strong></div>
        <div className="topbar-actions"><span className="demo-pill"><FlaskConical size={12} /> Mock Slurm environment</span><span className={styles.adminIdentity}><ShieldCheck size={19} /><span>{user?.name} · Administrator</span></span></div>
      </header>
      <main id="admin-content" className="dashboard-main" tabIndex={-1}>
        {data?.storageWarning && <div className="notice" role="status"><AlertCircle size={17} />{data.storageWarning}</div>}
        {error ? <div className="notice error" role="alert"><div>{error}<br /><button className="button" onClick={() => void refresh()}>Retry loading admin data</button></div></div> : children}
        <footer className="workspace-footer"><span>© UniCompute · Administration</span><span><ShieldCheck size={12} /> Authenticated account · Simulated workspace data</span></footer>
      </main>
    </div>
  </div>;
}
