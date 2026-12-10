import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';

type Row = Record<string, any>;

interface ModelSpec {
  /** Fields that must be unique (null/undefined values are ignored, like SQL). */
  uniques: string[];
  defaults: () => Row;
}

const cmp = (v: any) => (v instanceof Date ? v.getTime() : v);

function matches(row: Row, where?: Row): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, cond]) => {
    if (cond === undefined) return true;
    const value = row[key];
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('in' in cond && !cond.in.includes(value)) return false;
      if ('not' in cond && value === cond.not) return false;
      if ('lt' in cond && !(cmp(value) < cmp(cond.lt))) return false;
      if ('gt' in cond && !(cmp(value) > cmp(cond.gt))) return false;
      return true;
    }
    return value === cond;
  });
}

function prismaError(code: string, message: string) {
  return Object.assign(new Error(message), { code });
}

/** Minimal in-memory stand-in for a Prisma model delegate (development/testing only). */
class MemoryDelegate {
  private rows = new Map<string, Row>();
  constructor(private readonly spec: ModelSpec) {}

  private all(): Row[] {
    return Array.from(this.rows.values());
  }

  private sorted(rows: Row[], orderBy?: Row | Row[]): Row[] {
    const orders = (Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : []).flatMap((o) => Object.entries(o));
    if (!orders.length) return rows;
    // Reverse first for descending so equal timestamps keep "newest inserted first" (stable sort).
    const out = orders[0][1] === 'desc' ? [...rows].reverse() : [...rows];
    return out.sort((a, b) => {
      for (const [field, dir] of orders) {
        const x = cmp(a[field]);
        const y = cmp(b[field]);
        if (x < y) return dir === 'desc' ? 1 : -1;
        if (x > y) return dir === 'desc' ? -1 : 1;
      }
      return 0;
    });
  }

  async create({ data }: { data: Row }) {
    const now = new Date();
    const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    const row: Row = { ...this.spec.defaults(), id: randomUUID(), createdAt: now, updatedAt: now, ...clean };
    for (const field of this.spec.uniques) {
      if (row[field] != null && this.all().some((r) => r[field] === row[field])) {
        throw prismaError('P2002', `Unique constraint failed on the fields: (\`${field}\`)`);
      }
    }
    this.rows.set(row.id, row);
    return { ...row };
  }

  async findUnique({ where }: { where: Row }) {
    return this.findFirst({ where });
  }

  async findFirst({ where, orderBy }: { where?: Row; orderBy?: Row | Row[] } = {}) {
    const found = this.sorted(this.all().filter((r) => matches(r, where)), orderBy)[0];
    return found ? { ...found } : null;
  }

  async findMany({ where, orderBy, take, skip }: { where?: Row; orderBy?: Row | Row[]; take?: number; skip?: number } = {}) {
    let items = this.sorted(this.all().filter((r) => matches(r, where)), orderBy);
    if (skip) items = items.slice(skip);
    if (take !== undefined) items = items.slice(0, take);
    return items.map((r) => ({ ...r }));
  }

  async update({ where, data }: { where: Row; data: Row }) {
    const existing = this.all().find((r) => matches(r, where));
    if (!existing) throw prismaError('P2025', 'Record to update not found.');
    const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
    Object.assign(existing, clean, { updatedAt: new Date() });
    return { ...existing };
  }

  async updateMany({ where, data }: { where?: Row; data: Row }) {
    const targets = this.all().filter((r) => matches(r, where));
    targets.forEach((r) => Object.assign(r, data, { updatedAt: new Date() }));
    return { count: targets.length };
  }

  async count({ where }: { where?: Row } = {}) {
    return this.all().filter((r) => matches(r, where)).length;
  }

  async deleteMany({ where }: { where?: Row } = {}) {
    const targets = this.all().filter((r) => matches(r, where));
    targets.forEach((r) => this.rows.delete(r.id));
    return { count: targets.length };
  }
}

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private client: PrismaClient | null = null;
  private isConnected = false;

  private readonly memory = {
    user: new MemoryDelegate({ uniques: ['email'], defaults: () => ({ role: 'RESEARCHER' }) }),
    refreshToken: new MemoryDelegate({ uniques: ['tokenHash'], defaults: () => ({}) }),
    creditGrant: new MemoryDelegate({ uniques: ['paymentId'], defaults: () => ({ note: null, paymentId: null }) }),
    payment: new MemoryDelegate({
      uniques: ['providerRef'],
      defaults: () => ({ status: 'PENDING', providerRef: null, completedAt: null }),
    }),
    job: new MemoryDelegate({
      uniques: ['schedulerJobId'],
      defaults: () => ({
        simulateFailure: false,
        status: 'Pending',
        submittedAt: new Date(),
        startedAt: null,
        finishedAt: null,
        chargedCredits: 0,
        progress: 0,
        failureReason: null,
      }),
    }),
  };

  async onModuleInit() {
    try {
      this.client = new PrismaClient();
      await this.client.$connect();
      this.isConnected = true;
      this.logger.log('Connected to PostgreSQL via Prisma');
    } catch (err) {
      this.isConnected = false;
      this.logger.warn(
        `PostgreSQL not reachable (${err instanceof Error ? err.message : String(err)}). Using in-memory fallback store for development/testing. Data is lost on restart.`
      );
    }
  }

  async onModuleDestroy() {
    if (this.client && this.isConnected) {
      await this.client.$disconnect();
    }
  }

  get isPostgresActive(): boolean {
    return this.isConnected;
  }

  private delegate(name: keyof PrismaService['memory']): any {
    return this.isConnected && this.client ? (this.client as any)[name] : this.memory[name];
  }

  get user(): any {
    return this.delegate('user');
  }
  get refreshToken(): any {
    return this.delegate('refreshToken');
  }
  get creditGrant(): any {
    return this.delegate('creditGrant');
  }
  get payment(): any {
    return this.delegate('payment');
  }
  get job(): any {
    return this.delegate('job');
  }
}
