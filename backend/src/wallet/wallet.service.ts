import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { KeyedMutex } from '../common/async-lock';
import { roundCredits } from '../common/credits';
import { getConfig } from '../config/config';

export type GrantKind = 'STARTER' | 'TOPUP' | 'ADMIN' | 'DEMO';

export const GRANT_LABELS: Record<GrantKind, string> = {
  STARTER: 'Starter credits',
  TOPUP: 'Credit purchase',
  ADMIN: 'Admin grant',
  DEMO: 'Demo top-up',
};

export interface CreditBalance {
  available: number;
  reserved: number;
  consumed: number;
  granted: number;
  starter: number;
}

export interface GrantView {
  id: string;
  amount: number;
  createdAt: string;
  kind: string;
  note: string | null;
}

const ACTIVE = ['Pending', 'Running'];

/**
 * Balance model (same as the frontend's):
 *   available = granted - reserved(active jobs' estimates) - consumed(jobs' charged credits)
 * It is derived from grants + jobs, so it can never drift from the job records.
 */
@Injectable()
export class WalletService {
  private readonly locks = new KeyedMutex();

  constructor(private readonly prisma: PrismaService) {}

  /** Run `fn` while holding this user's wallet lock (use around check-then-reserve). */
  runExclusive<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    return this.locks.run(`wallet:${userId}`, fn);
  }

  async getBalance(userId: string): Promise<CreditBalance> {
    const [grants, jobs] = await Promise.all([
      this.prisma.creditGrant.findMany({ where: { userId } }),
      this.prisma.job.findMany({ where: { userId } }),
    ]);
    const granted = roundCredits(grants.reduce((n: number, g: any) => n + g.amount, 0));
    const reserved = roundCredits(
      jobs.filter((j: any) => ACTIVE.includes(j.status)).reduce((n: number, j: any) => n + j.estimatedCredits, 0)
    );
    const consumed = roundCredits(jobs.reduce((n: number, j: any) => n + j.chargedCredits, 0));
    return {
      granted,
      reserved,
      consumed,
      available: roundCredits(granted - reserved - consumed),
      starter: getConfig().starterCredits,
    };
  }

  async grant(userId: string, amount: number, kind: GrantKind, opts: { note?: string; paymentId?: string } = {}) {
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Grant amount must be positive');
    return this.prisma.creditGrant.create({
      data: { userId, amount: roundCredits(amount), kind, note: opts.note ?? null, paymentId: opts.paymentId ?? null },
    });
  }

  async listGrants(userId: string): Promise<GrantView[]> {
    const grants = await this.prisma.creditGrant.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
    return grants.map((g: any) => ({
      id: g.id,
      amount: g.amount,
      createdAt: g.createdAt instanceof Date ? g.createdAt.toISOString() : String(g.createdAt),
      kind: GRANT_LABELS[g.kind as GrantKind] ?? g.kind,
      note: g.note ?? null,
    }));
  }
}
