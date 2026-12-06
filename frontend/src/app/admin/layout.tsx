import AdminShell from "@/components/AdminShell";
import { HPCProvider } from "@/components/HPCProvider";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <HPCProvider><AdminShell>{children}</AdminShell></HPCProvider>;
}
