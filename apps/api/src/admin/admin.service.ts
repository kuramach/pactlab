import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { BugReportDetailView, BugReportSummaryView, FileBugReportInput, MyBugReportView, TriageBugInput } from '@pactlab/contracts';
import { demoShares, emailEvents, NoDemoSlotFreeError, OperatorRequiredError, operatorOps, prismaExecutor, withTenant, type BugListRow, type DemoShareHours, type MyBugRow, type PrismaClient, type SqlExecutor } from '@pactlab/db';
import { bugFingerprint, bugReference, scrubContext, type TenantContext } from '@pactlab/domain';
import type { EmailSender } from '../email-login/email-sender';
import { demoTokenHash, newDemoToken, openDemoToken, sealDemoToken } from '../demo-links/demo-links';
import { emails } from '../email-login/emails';
import { decide, listPending } from '../ops/organizations';
import { PRISMA } from '../tokens';

export const ADMIN_SETTINGS = Symbol('ADMIN_SETTINGS');
export interface AdminSettings {
  readonly emailSender: EmailSender | null;
  readonly loginUrl: string;
  readonly appVersion: string;
  readonly environment: string;
  /** The API's token secret, to seal shared-demo links so they can be opened again; null keeps them show-once. */
  readonly linkSealSecret: string | null;
}

const summary = (row: BugListRow): BugReportSummaryView => ({
  id: row.id,
  reference: bugReference(row.number),
  organizationName: row.organizationName,
  trigger: row.trigger,
  title: row.title,
  severity: row.severity,
  status: row.status,
  occurrences: row.occurrences,
  firstSeenAt: row.firstSeenAt.toISOString(),
  lastSeenAt: row.lastSeenAt.toISOString(),
  hasScreenshot: row.hasScreenshot,
});

const mine = (row: MyBugRow): MyBugReportView => ({
  id: row.id,
  reference: bugReference(row.number),
  trigger: row.trigger,
  title: row.title,
  severity: row.severity,
  status: row.status,
  occurrences: row.occurrences,
  filedAt: row.firstSeenAt.toISOString(),
  lastSeenAt: row.lastSeenAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  page: row.route,
  dealId: row.dealId,
  hasScreenshot: row.hasScreenshot,
  hasReply: row.hasReply,
});

const PNG = [0x89, 0x50, 0x4e, 0x47];
const JPEG = [0xff, 0xd8, 0xff];
const startsWith = (bytes: Uint8Array, magic: number[]) => magic.every((byte, index) => bytes[index] === byte);

/**
 * The operator console (T-072): approvals, organizations, users, usage and
 * the bug inbox — metadata only, never deal content, no impersonation. Every
 * cross-organization read or write runs through an `app_ops_*` function that
 * checks the actor is a platform operator; actions are audited there.
 * Bug reports: anyone signed in files them; operators triage them.
 */
@Injectable()
export class AdminService {
  private readonly sql: SqlExecutor;

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(ADMIN_SETTINGS) private readonly settings: AdminSettings,
  ) {
    this.sql = prismaExecutor(prisma);
  }

  /** Run an operator action; a non-operator gets 403. */
  private async asOperator<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof OperatorRequiredError) throw new ForbiddenException();
      throw error;
    }
  }

  // --- Shared demos (T-113) ------------------------------------------------------------

  demoSlots(tenant: TenantContext) {
    return this.asOperator(async () => ({
      items: (await demoShares.slots(this.sql, tenant.userId)).map((slot) => ({
        ...slot,
        resetAt: slot.resetAt?.toISOString() ?? null,
        share: slot.share ? { ...slot.share, startsAt: slot.share.startsAt.toISOString(), endsAt: slot.share.endsAt.toISOString(), lastUsedAt: slot.share.lastUsedAt?.toISOString() ?? null } : null,
      })),
    }));
  }

  /** A share's links and invite text, the same builder as at share time. */
  private async demoInvite(tenant: TenantContext, input: { buyer: string; seller: string; endsAt: Date; recipientEmail?: string | null; recipientName?: string | null; note?: string | null }) {
    const link = (token: string) => new URL(`/demo/${token}`, this.settings.loginUrl).toString();
    const sharer = await withTenant(this.prisma, tenant, (tx) => tx.user.findUnique({ where: { id: tenant.userId }, select: { displayName: true, email: true } }));
    const message = emails.demoInvite(input.recipientEmail ?? '', {
      recipientName: input.recipientName ?? null,
      sharerName: sharer?.displayName ?? 'The Pactlab team',
      sharerEmail: sharer?.email ?? null,
      note: input.note ?? null,
      buyerUrl: link(input.buyer),
      sellerUrl: link(input.seller),
      endsAt: input.endsAt,
    });
    return { buyerUrl: link(input.buyer), sellerUrl: link(input.seller), message };
  }

  /**
   * A live share's links again (audited as `demo.links_viewed`). `available: false` for a share
   * made before links were kept, or where this environment cannot open them.
   */
  demoLinks(tenant: TenantContext, shareId: string) {
    return this.asOperator(async () => {
      const share = await demoShares.links(this.sql, tenant.userId, shareId);
      if (!share) throw new NotFoundException();
      const secret = this.settings.linkSealSecret;
      const buyer = secret && share.buyer ? openDemoToken(secret, share.buyer) : null;
      const seller = secret && share.seller ? openDemoToken(secret, share.seller) : null;
      if (!buyer || !seller) return { available: false as const, sharedWith: share.sharedWith, endsAt: share.endsAt.toISOString() };
      const { buyerUrl, sellerUrl, message } = await this.demoInvite(tenant, { buyer, seller, endsAt: share.endsAt });
      return { available: true as const, sharedWith: share.sharedWith, endsAt: share.endsAt.toISOString(), buyerUrl, sellerUrl, inviteText: { subject: message.subject, body: message.text } };
    });
  }

  /** Lend a free demo: the two links are returned now, and kept sealed so an operator can open them again. */
  shareDemo(tenant: TenantContext, input: { sharedWith: string; hours: DemoShareHours; recipientEmail?: string | null; recipientName?: string | null; note?: string | null }) {
    return this.asOperator(async () => {
      const buyer = newDemoToken();
      const seller = newDemoToken();
      try {
        const share = await demoShares.share(this.sql, tenant.userId, { sharedWith: input.sharedWith, hours: input.hours, buyerTokenHash: demoTokenHash(buyer), sellerTokenHash: demoTokenHash(seller) });
        const secret = this.settings.linkSealSecret;
        const linksKept = secret ? await demoShares.sealLinks(this.sql, tenant.userId, share.shareId, { buyer: sealDemoToken(secret, buyer), seller: sealDemoToken(secret, seller) }) : false;
        const { buyerUrl, sellerUrl, message } = await this.demoInvite(tenant, { buyer, seller, endsAt: share.endsAt, recipientEmail: input.recipientEmail ?? null, recipientName: input.recipientName ?? null, note: input.note ?? null });
        // Sent by Pactlab when an address is given; the same message comes back to paste into your own email either way.
        let emailed: 'SENT' | 'NOT_REQUESTED' | 'NO_SENDER' | 'FAILED' = 'NOT_REQUESTED';
        if (input.recipientEmail) {
          if (!this.settings.emailSender) emailed = 'NO_SENDER';
          else {
            emailed = await this.settings.emailSender.send(message).then(
              () => 'SENT' as const,
              () => 'FAILED' as const,
            );
          }
        }
        return { ...share, endsAt: share.endsAt.toISOString(), buyerUrl, sellerUrl, emailed, linksKept, inviteText: { subject: message.subject, body: message.text } };
      } catch (error) {
        if (error instanceof NoDemoSlotFreeError) throw new ConflictException({ code: 'NO_SLOT_FREE' });
        throw error;
      }
    });
  }

  endDemoShare(tenant: TenantContext, shareId: string) {
    return this.asOperator(async () => {
      if (!(await demoShares.end(this.sql, tenant.userId, shareId))) throw new NotFoundException();
      return { ended: true };
    });
  }

  resetDemoSlot(tenant: TenantContext, organizationId: string) {
    return this.asOperator(async () => {
      if (!(await demoShares.requestReset(this.sql, tenant.userId, organizationId))) throw new ConflictException({ code: 'DEMO_SHARED' });
      return { queued: true };
    });
  }

  async requireOperator(tenant: TenantContext): Promise<void> {
    if (!(await operatorOps.isOperator(this.sql, tenant.userId))) throw new ForbiddenException();
  }

  async overview(tenant: TenantContext) {
    await this.requireOperator(tenant);
    return { environment: this.settings.environment, appVersion: this.settings.appVersion };
  }

  pending(tenant: TenantContext) {
    return this.asOperator(async () => ({ items: await listPending(this.sql, tenant.userId) }));
  }

  /** Email health (T-109): SES events by type over the last 7 days, and the do-not-send list's size. Counts only. */
  emailHealth(tenant: TenantContext) {
    return this.asOperator(async () => ({ days: 7, ...(await emailEvents.health(this.sql, tenant.userId, 7)) }));
  }

  decide(tenant: TenantContext, slug: string, decision: 'approve' | 'reject') {
    return this.asOperator(async () => {
      const outcome = await decide(this.sql, slug, decision, { sender: this.settings.emailSender, loginUrl: this.settings.loginUrl }, tenant.userId);
      if (outcome.kind === 'not-found') throw new NotFoundException();
      return outcome;
    });
  }

  /** Organizations, newest first, a page at a time (T-126). */
  organizations(tenant: TenantContext, query: { q?: string | undefined; cursor?: string | undefined; limit: number }) {
    return this.asOperator(async () => {
      const page = await operatorOps.organizationsPage(this.sql, tenant.userId, { query: query.q ?? null }, query);
      return { ...page, items: page.items.map((org) => ({ ...org, createdAt: org.createdAt.toISOString() })) };
    });
  }

  setOrganizationStatus(tenant: TenantContext, organizationId: string, status: 'ACTIVE' | 'SUSPENDED') {
    return this.asOperator(async () => ({ changed: await operatorOps.setOrganizationStatus(this.sql, tenant.userId, organizationId, status) }));
  }

  setFlags(tenant: TenantContext, organizationId: string, flags: { pilotMode: boolean; liveConnectors: boolean }) {
    return this.asOperator(async () => {
      await operatorOps.setFlags(this.sql, tenant.userId, organizationId, flags);
      return flags;
    });
  }

  setMcp(tenant: TenantContext, organizationId: string, enabled: boolean) {
    return this.asOperator(async () => {
      await operatorOps.setMcp(this.sql, tenant.userId, organizationId, enabled);
      return { mcpEnabled: enabled };
    });
  }

  bankAccountCap(tenant: TenantContext, organizationId: string) {
    return this.asOperator(async () => ({ cap: await operatorOps.bankAccountCap(this.sql, tenant.userId, organizationId) }));
  }

  setBankAccountCap(tenant: TenantContext, organizationId: string, cap: number) {
    return this.asOperator(async () => {
      await operatorOps.setBankAccountCap(this.sql, tenant.userId, organizationId, cap);
      return { cap };
    });
  }

  /** Platform totals for Usage & health. */
  usage(tenant: TenantContext) {
    return this.asOperator(() => operatorOps.usageTotals(this.sql, tenant.userId));
  }

  /** Users (one row per membership), a page at a time (T-126). */
  users(tenant: TenantContext, query: { organizationId?: string | undefined; q?: string | undefined; cursor?: string | undefined; limit: number }) {
    return this.asOperator(() => operatorOps.usersPage(this.sql, tenant.userId, { organizationId: query.organizationId ?? null, query: query.q ?? null }, query));
  }

  setMemberStatus(tenant: TenantContext, organizationId: string, userId: string, status: 'ACTIVE' | 'SUSPENDED') {
    return this.asOperator(async () => ({ changed: await operatorOps.setMemberStatus(this.sql, tenant.userId, organizationId, userId, status) }));
  }

  connections(tenant: TenantContext, query: { cursor?: string | undefined; limit: number }) {
    return this.asOperator(async () => {
      const page = await operatorOps.connectionsPage(this.sql, tenant.userId, query);
      return { ...page, items: page.items.map((row) => ({ ...row, lastRunAt: row.lastRunAt?.toISOString() ?? null })) };
    });
  }

  audit(tenant: TenantContext, query: { action?: string | undefined; cursor?: string | undefined; limit: number }) {
    return this.asOperator(async () => {
      const page = await operatorOps.auditEventsPage(this.sql, tenant.userId, { action: query.action ?? null }, query);
      return { ...page, items: page.items.map((row) => ({ ...row, occurredAt: row.occurredAt.toISOString() })) };
    });
  }

  /** The caller's own organization's flags (any member). */
  flags(tenant: TenantContext) {
    return operatorOps.organizationFlags(this.sql, tenant.organizationId, tenant.userId);
  }

  // --- Bug reports -------------------------------------------------------------

  async fileBug(tenant: TenantContext, input: FileBugReportInput): Promise<{ id: string; reference: string; deduplicated: boolean }> {
    let screenshot: Uint8Array | null = null;
    if (input.screenshot) {
      screenshot = new Uint8Array(Buffer.from(input.screenshot.data, 'base64'));
      const valid = input.screenshot.contentType === 'image/png' ? startsWith(screenshot, PNG) : startsWith(screenshot, JPEG);
      if (!valid || screenshot.byteLength > 1_000_000) throw new UnprocessableEntityException({ code: 'SCREENSHOT_REFUSED' });
    }
    // Only deals the reporter can see are recorded on the report.
    const dealId = input.dealId && tenant.dealIds.includes(input.dealId as never) ? input.dealId : null;
    const error = input.context.error;
    const fingerprint =
      input.trigger === 'USER_REPORT'
        ? `user:${tenant.userId}:${Date.now()}`
        : bugFingerprint({ errorName: error?.name ?? 'Error', stack: error?.stack ?? null, route: input.context.route ?? null });
    const context = scrubContext({
      ...input.context,
      userId: tenant.userId,
      organizationId: tenant.organizationId,
      dealId,
      environment: this.settings.environment,
      serverAppVersion: this.settings.appVersion,
    }) as Record<string, unknown>;
    const filed = await operatorOps.fileBug(this.sql, {
      organizationId: tenant.organizationId,
      dealId,
      reporterUserId: tenant.userId,
      trigger: input.trigger,
      fingerprint,
      title: String(scrubContext(input.title)),
      whatHappened: input.whatHappened === null ? null : String(scrubContext(input.whatHappened)),
      expected: input.expected === null ? null : String(scrubContext(input.expected)),
      severity: input.severity,
      context,
      screenshot,
      screenshotType: screenshot ? (input.screenshot?.contentType ?? null) : null,
    });
    return { id: filed.id, reference: bugReference(filed.number), deduplicated: filed.deduplicated };
  }

  /** A server error the user hit: filed automatically, deduplicated by fingerprint. Never throws. */
  async fileServerError(input: { organizationId: string; userId: string | null; route: string; errorName: string; stack: string | null; requestId: string }): Promise<void> {
    try {
      await operatorOps.fileBug(this.sql, {
        organizationId: input.organizationId,
        dealId: null,
        reporterUserId: input.userId,
        trigger: 'BACKEND_EXCEPTION',
        fingerprint: bugFingerprint({ errorName: input.errorName, stack: input.stack, route: input.route }),
        title: `Server error: ${input.errorName} on ${input.route.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ':id')}`.slice(0, 200),
        whatHappened: null,
        expected: null,
        severity: 'HIGH',
        context: scrubContext({ route: input.route, errorName: input.errorName, stack: input.stack, requestId: input.requestId, environment: this.settings.environment, appVersion: this.settings.appVersion }) as Record<string, unknown>,
        screenshot: null,
        screenshotType: null,
      });
    } catch {
      // Bug filing must never turn one failure into two.
    }
  }

  /** The caller's own reports (Bugs submitted); scoped to them in SQL. */
  async myBugs(tenant: TenantContext): Promise<{ items: MyBugReportView[] }> {
    return { items: (await operatorOps.myBugs(this.sql, tenant.userId)).map(mine) };
  }

  /** One of the caller's own reports, with Pactlab's reply. Anyone else's is not found. */
  async myBug(tenant: TenantContext, bugId: string) {
    const row = await operatorOps.myBug(this.sql, tenant.userId, bugId);
    if (!row) throw new NotFoundException();
    return { ...mine(row), whatHappened: row.whatHappened, expected: row.expected, reply: row.reply };
  }

  async myScreenshot(tenant: TenantContext, bugId: string) {
    const row = await operatorOps.myBug(this.sql, tenant.userId, bugId);
    if (!row?.screenshot || !row.screenshotType) throw new NotFoundException();
    return { bytes: row.screenshot, contentType: row.screenshotType };
  }

  /** The bug inbox, most recently seen first, filtered and paged in the database (T-126). */
  bugs(tenant: TenantContext, query: { status?: string | undefined; severity?: string | undefined; cursor?: string | undefined; limit: number }) {
    return this.asOperator(async () => {
      const page = await operatorOps.bugsPage(this.sql, tenant.userId, { mine: false, status: query.status ?? null, severity: query.severity ?? null }, query);
      return { ...page, items: page.items.map(summary) };
    });
  }

  bug(tenant: TenantContext, bugId: string): Promise<BugReportDetailView> {
    return this.asOperator(async () => {
      const row = await operatorOps.bug(this.sql, tenant.userId, bugId);
      if (!row) throw new NotFoundException();
      return {
        ...summary(row),
        organizationId: row.organizationId,
        dealId: row.dealId,
        reporterUserId: row.reporterUserId,
        fingerprint: row.fingerprint,
        whatHappened: row.whatHappened,
        expected: row.expected,
        context: row.context,
        internalNotes: row.internalNotes,
        reporterNote: row.reporterNote,
      };
    });
  }

  screenshot(tenant: TenantContext, bugId: string) {
    return this.asOperator(async () => {
      const row = await operatorOps.bug(this.sql, tenant.userId, bugId);
      if (!row?.screenshot || !row.screenshotType) throw new NotFoundException();
      return { bytes: row.screenshot, contentType: row.screenshotType };
    });
  }

  triage(tenant: TenantContext, bugId: string, input: TriageBugInput) {
    return this.asOperator(async () => {
      // A triage without a reply keeps the one already sent.
      const reporterNote = input.reporterNote === undefined ? ((await operatorOps.bug(this.sql, tenant.userId, bugId))?.reporterNote ?? null) : input.reporterNote;
      if (!(await operatorOps.triageBug(this.sql, tenant.userId, bugId, { status: input.status, severity: input.severity, internalNotes: input.internalNotes, reporterNote }))) throw new NotFoundException();
      return this.bug(tenant, bugId);
    });
  }

  /**
   * A confirmed bug as a T-style task file for `tasks/ready/` (copy or
   * download; no repository credentials in the app). Built only from the
   * already-scrubbed report, so it carries no secrets.
   */
  async exportTask(tenant: TenantContext, bugId: string, consoleUrl: string): Promise<{ fileName: string; markdown: string }> {
    const bug = await this.bug(tenant, bugId);
    const context = bug.context as { route?: string; error?: { name?: string; message?: string; stack?: string }; userAgent?: string; appVersion?: string; environment?: string };
    const markdown = [
      `# ${bug.reference} — ${bug.title}`,
      '',
      `Status: ready`,
      `Needs: none`,
      `Touches: (decide from the suspect paths below)`,
      `Lane: core`,
      `Context: standard`,
      `Checks: pnpm lint && pnpm typecheck && pnpm test && pnpm test:e2e`,
      '',
      `## Report`,
      '',
      `- **Severity:** ${bug.severity} · **Trigger:** ${bug.trigger} · **Occurrences:** ${bug.occurrences} (first ${bug.firstSeenAt.slice(0, 10)}, last ${bug.lastSeenAt.slice(0, 10)})`,
      `- **What happened:** ${bug.whatHappened ?? '—'}`,
      `- **Expected:** ${bug.expected ?? '—'}`,
      '',
      `## Reproduce`,
      '',
      `1. Sign in to the ${context.environment ?? 'local'} environment as a member of an organization like the reporter's.`,
      `2. Open \`${context.route ?? '(route not recorded)'}\`.`,
      `3. Repeat the action described above; the failure should reproduce.`,
      '',
      `## Context (scrubbed)`,
      '',
      '```',
      `app version: ${context.appVersion ?? '—'}`,
      `browser: ${context.userAgent ?? '—'}`,
      `error: ${context.error ? `${context.error.name ?? ''}: ${context.error.message ?? ''}` : '—'}`,
      context.error?.stack ? `stack:\n${context.error.stack}` : 'stack: —',
      '```',
      '',
      bug.hasScreenshot ? `Screenshot: ${consoleUrl}/admin/bugs/${bug.id} (operators only)` : 'Screenshot: none attached',
      '',
      `## Acceptance`,
      '',
      `- The steps above no longer fail; a regression test covers them.`,
      `- No new secrets, people data or deal content appear in logs or bug context.`,
      '',
    ].join('\n');
    return { fileName: `${bug.reference}.md`, markdown };
  }
}
