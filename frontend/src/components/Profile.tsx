"use client";
import { ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "./AuthProvider";
import { Loading, PageHeading, Panel } from "./ui";
export default function Profile() {
  const user = useAuth();
  if (!user) return <Loading />;
  return <><PageHeading title="Profile & Security" description="Your verified account information." /><div className="split-layout"><Panel title="Account profile" action={<UserRound size={18} />}><div className="panel-body"><dl className="detail-list">{[["Full name", user.name], ["Email address", user.email], ["Institution", user.institution], ["Role", user.role === "ADMIN" ? "Administrator" : "Researcher"], ["Account ID", user.id]].map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl></div></Panel><Panel title="Security & storage" action={<ShieldCheck size={18} />}><div className="panel-body article"><h3>Your account</h3><p>Your identity and access role come from the university account service. Use Sign out to end this browser session.</p><h3>Workspace demonstration</h3><p>Jobs and credits remain simulated and are saved in this browser. They are separate from your account. Profile editing and password recovery are not available here yet.</p></div></Panel></div></>;
}
