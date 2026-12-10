import type { HPCService } from "@/types/hpc";
import { apiHpcService } from "./api-hpc-service";
import { hpcService as browserHpcService } from "./mock-hpc-service";

/**
 * Which job service the screens use. Set in frontend/.env.local:
 *   NEXT_PUBLIC_HPC_SERVICE=api      -> NestJS backend (jobs reach the backend's scheduler)
 *   anything else / unset            -> in-browser simulation (no backend needed)
 * Restart `npm run dev` after changing it.
 */
export const usingBackend = process.env.NEXT_PUBLIC_HPC_SERVICE === "api";

export const hpcService: HPCService = usingBackend ? apiHpcService : browserHpcService;
