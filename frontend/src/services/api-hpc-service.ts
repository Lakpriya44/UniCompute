import { restoreSession } from "@/app/login/actions";
import type { CreditBalance, CreditGrant, DashboardData, HPCJob, HPCService, JobResults, JobSubmission, ResourceAvailability } from "@/types/hpc";

type ApiUser = { id: string; name: string; email: string; institution: string; role: "ADMIN" | "RESEARCHER" };

/** HPCProvider polls every second; the backend allows 120 requests a minute, so reuse recent results. */
const DASHBOARD_TTL_MS = 2500;

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function send<T>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const response = await fetch(`/api/hpc/${path}`, {
    ...init,
    cache: "no-store",
    headers: init.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (response.status === 401 && !retried) {
    // Access tokens last 15 minutes. Renew once with the refresh cookie (same lock as the /session page).
    const renew = () => restoreSession();
    const result = typeof navigator !== "undefined" && navigator.locks ? await navigator.locks.request("unicompute-session", renew) : await renew();
    if (result.ok) return send<T>(path, init, true);
    window.location.replace("/login?expired=1");
    throw new ApiError(401, "Your session has ended. Please sign in again.");
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = Array.isArray(payload?.message) ? payload.message.join(" ") : payload?.message;
    throw new ApiError(response.status, typeof message === "string" && message ? message : "The UniCompute API returned an error.");
  }
  return payload as T;
}

/** HPCService backed by the NestJS API. Job states come from the backend's scheduler adapter (SCHEDULER_MODE). */
export class ApiHPCService implements HPCService {
  private user: DashboardData["user"] | null = null;
  private cached: { at: number; data: DashboardData } | null = null;
  private inFlight: Promise<DashboardData> | null = null;

  async getDashboard(): Promise<DashboardData> {
    if (this.cached && Date.now() - this.cached.at < DASHBOARD_TTL_MS) return this.cached.data;
    this.inFlight ??= this.load().finally(() => { this.inFlight = null; });
    return this.inFlight;
  }

  private async load(): Promise<DashboardData> {
    const [jobs, resources, wallet] = await Promise.all([
      send<HPCJob[]>("jobs"),
      send<ResourceAvailability>("resources/availability"),
      send<{ credits: CreditBalance; grants: CreditGrant[] }>("wallet"),
    ]);
    if (!this.user) {
      const me = await send<ApiUser>("users/me");
      this.user = { id: me.id, name: me.name, email: me.email, institution: me.institution, role: "Researcher" };
    }
    const data: DashboardData = {
      user: this.user,
      jobs,
      // The API has no admin soft delete yet, so nothing is ever in the deleted list.
      deletedJobs: [],
      resources,
      credits: wallet.credits,
      grants: wallet.grants,
      updatedAt: new Date().toISOString(),
      storageWarning: null,
    };
    this.cached = { at: Date.now(), data };
    return data;
  }

  async submitJob(submission: JobSubmission): Promise<HPCJob> {
    const job = await send<HPCJob>("jobs", { method: "POST", body: JSON.stringify(submission) });
    this.cached = null;
    return job;
  }

  async cancelJob(id: string): Promise<void> {
    await send<HPCJob>(`jobs/${encodeURIComponent(id)}/cancel`, { method: "POST", body: "{}" });
    this.cached = null;
  }

  async addDemoCredits(amount: number): Promise<void> {
    await send("wallet/demo-topup", { method: "POST", body: JSON.stringify({ amount }) });
    this.cached = null;
  }

  /** Admin soft delete exists only in the browser simulation; the API has no endpoint for it yet. */
  async deleteJob(): Promise<void> {
    throw new ApiError(501, "Deleting jobs is not available with the UniCompute API yet.");
  }

  async restoreJob(): Promise<void> {
    throw new ApiError(501, "Restoring jobs is not available with the UniCompute API yet.");
  }

  /** Log and result references for one of the user's jobs (GET /jobs/:id/results). */
  getJobResults(id: string): Promise<JobResults> {
    return send<JobResults>(`jobs/${encodeURIComponent(id)}/results`);
  }
}

export const apiHpcService = new ApiHPCService();
