import type { LineAllowanceView } from '@pactlab/contracts';
import type { LineChannel } from '@pactlab/connectors';
import { contacts, type PrismaClient } from '@pactlab/db';

/**
 * LINE's monthly allowance (T-182, ADR 0069). The Pactlab Official Account is on the free plan
 * (コミュニケーションプラン: 200 push messages a month, no extra messages); a paid plan is a paid
 * dependency and needs Kumar's approval first. Pactlab stops by itself at `cap` (the free allowance
 * unless an approved plan raises it), counting its own sends this month, and also at the limit LINE
 * reports. Past it, nothing more goes out on LINE: email and the inbox still carry every item, and the
 * operator console says "LINE monthly allowance reached".
 */
export const LINE_FREE_MONTHLY_MESSAGES = 200;

export class LineAllowance {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly line: LineChannel | null,
    readonly cap: number = LINE_FREE_MONTHLY_MESSAGES,
  ) {}

  async status(): Promise<LineAllowanceView> {
    const sentThisMonth = await contacts.lineMonthSent(this.prisma);
    // LINE's own count may lag; a failed read leaves Pactlab's own count to decide.
    // silent-ok: the console shows the provider figures as unavailable; Pactlab's own count still caps sends.
    const provider = this.line ? await this.line.quota().catch(() => null) : null;
    const remaining = this.remainingOf(sentThisMonth, provider);
    return { configured: this.line !== null, cap: this.cap, sentThisMonth, provider, reached: this.line !== null && remaining <= 0 };
  }

  /** How many more LINE messages may go out this month. */
  async remaining(): Promise<number> {
    const status = await this.status();
    return this.remainingOf(status.sentThisMonth, status.provider);
  }

  private remainingOf(sent: number, provider: { limit: number | null; used: number } | null): number {
    const own = this.cap - sent;
    const theirs = provider?.limit === null || provider === null ? Number.POSITIVE_INFINITY : provider.limit - provider.used;
    return Math.max(0, Math.min(own, theirs));
  }
}
