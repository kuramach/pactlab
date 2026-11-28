import { createHmac, timingSafeEqual } from 'node:crypto';
import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import {
  featureTaskDraftSchema,
  type ApproveFeatureRequestView,
  type FeatureRequestDetailView,
  type FeatureRequestSummaryView,
  type FeatureTaskDraftInput,
  type MyFeatureRequestView,
} from '@pactlab/contracts';
import { featureRequests, OperatorRequiredError, prismaExecutor, type FeatureRequestChange, type FeatureRequestDetailRow, type FeatureRequestRow, type MyFeatureRequestRow, type PrismaClient, type SqlExecutor } from '@pactlab/db';
import { featureRequestReference, featureTaskIssue, proposeFeatureTask, requesterStatus, type TenantContext } from '@pactlab/domain';
import type { Logger } from '@pactlab/observability';
import type { EmailSender } from '../email-login/email-sender';
import { LOGGER, PRISMA } from '../tokens';
import { featureRequestEmails } from './feature-request-emails';

export const FEATURE_REQUEST_SETTINGS = Symbol('FEATURE_REQUEST_SETTINGS');
export interface FeatureRequestSettings {
  readonly emailSender: EmailSender | null;
  /** The team's address, which site visitors reply to when asked a question. */
  readonly teamEmail: string | null;
  /** `owner/repo` the approved task is filed in (through the triage-to-task workflow); null shows the issue text to paste. */
  readonly taskRepository: string | null;
  /** Signs the workflow's callback; null turns the callback off (the console's "Record task" does it by hand). */
  readonly callbackSecret: string | null;
  /** The app's address, so a signed-in requester's email can link to their requests. */
  readonly appUrl: string | null;
}

const summary = (row: FeatureRequestRow): FeatureRequestSummaryView => ({
  id: row.id,
  reference: featureRequestReference(row.number),
  title: row.title,
  surface: row.surface,
  locale: row.locale,
  page: row.page,
  status: row.status,
  supporters: row.supporters,
  similar: row.similarTo && row.similarNumber !== null ? { id: row.similarTo, reference: featureRequestReference(row.similarNumber), status: row.similarStatus ?? '', reason: row.similarReason } : null,
  decisionReason: row.decisionReason,
  taskId: row.taskId,
  createdAt: row.createdAt.toISOString(),
});

const mine = (row: MyFeatureRequestRow): MyFeatureRequestView => {
  const status = requesterStatus(row.status);
  return {
    id: row.id,
    reference: featureRequestReference(row.number),
    title: row.title,
    description: row.description,
    status: status.step,
    statusLabel: status.label,
    statusDetail: status.detail,
    reason: row.declinedReason,
    question: row.question,
    // A task id is only shown once the proposal is approved (a task exists).
    taskId: status.step === 'APPROVED' || status.step === 'SHIPPED' ? row.taskId : null,
    prUrl: status.step === 'SHIPPED' || status.step === 'APPROVED' ? row.prUrl : null,
    whatsNewUrl: status.step === 'SHIPPED' ? row.whatsNewUrl : null,
    askedAt: row.askedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
};

/**
 * The feature-request triage (T-176): the operator's queue and actions, a requester's own list and replies,
 * and the workflow's callback. Nothing becomes a task without the operator's approval: approving opens the
 * issue the triage-to-task workflow (T-150) turns into the task file, so the API holds no GitHub token.
 */
@Injectable()
export class FeatureRequestsService {
  private readonly sql: SqlExecutor;

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(FEATURE_REQUEST_SETTINGS) private readonly settings: FeatureRequestSettings,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.sql = prismaExecutor(prisma);
  }

  private async asOperator<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof OperatorRequiredError) throw new ForbiddenException();
      throw error;
    }
  }

  /** Tell people of a change; a failed email never undoes the decision. */
  private async notify(emails: readonly string[], build: (to: string) => ReturnType<typeof featureRequestEmails.declined>): Promise<void> {
    const sender = this.settings.emailSender;
    if (!sender) return;
    for (const to of emails) {
      try {
        await sender.send(build(to));
      } catch {
        this.logger.warn({ event: 'feature_request.email_failed' }, 'feature request email was not sent');
      }
    }
  }

  private requireChanged(change: FeatureRequestChange): FeatureRequestChange {
    if (change.outcome === 'not-found') throw new NotFoundException();
    if (change.outcome === 'invalid-state') throw new ConflictException({ code: 'INVALID_STATE' });
    return change;
  }

  // --- Operator ------------------------------------------------------------------------------

  list(tenant: TenantContext, query: { status?: string | undefined; q?: string | undefined; cursor?: string | undefined; limit: number }) {
    return this.asOperator(async () => {
      const page = await featureRequests.page(this.sql, tenant.userId, { status: query.status ?? null, query: query.q ?? null }, query);
      return { ...page, items: page.items.map(summary) };
    });
  }

  get(tenant: TenantContext, id: string): Promise<FeatureRequestDetailView> {
    return this.asOperator(async () => {
      const row = await featureRequests.get(this.sql, tenant.userId, id);
      if (!row) throw new NotFoundException();
      const supporters = await featureRequests.supporters(this.sql, tenant.userId, id);
      const similar = row.similarTo ? await this.similar(tenant, row) : null;
      return this.detail(row, supporters, similar);
    });
  }

  private async similar(tenant: TenantContext, row: FeatureRequestDetailRow) {
    const other = row.similarTo ? await featureRequests.get(this.sql, tenant.userId, row.similarTo) : null;
    return other ? { id: other.id, reference: featureRequestReference(other.number), status: other.status, reason: other.decisionReason } : null;
  }

  private detail(row: FeatureRequestDetailRow, supporters: Awaited<ReturnType<typeof featureRequests.supporters>>, similar: FeatureRequestSummaryView['similar']): FeatureRequestDetailView {
    const parsed = featureTaskDraftSchema.safeParse(row.taskDraft);
    return {
      id: row.id,
      reference: featureRequestReference(row.number),
      title: row.title,
      description: row.description,
      surface: row.surface,
      locale: row.locale,
      page: row.page,
      status: row.status,
      supporters: supporters.length,
      similar,
      decisionReason: row.decisionReason,
      taskId: row.taskId,
      createdAt: row.createdAt.toISOString(),
      excerpt: row.excerpt,
      infoQuestion: row.infoQuestion,
      infoReply: row.infoReply,
      taskFile: row.taskFile,
      prUrl: row.prUrl,
      whatsNewUrl: row.whatsNewUrl,
      proposedTask: proposeFeatureTask(row.surface),
      approvedTask: parsed.success ? parsed.data : null,
      approvalIssue: row.status === 'APPROVAL_PENDING' && parsed.success ? this.issueFor(row, parsed.data) : null,
      requesters: supporters.map((who) => ({ userId: who.userId, organizationName: who.organizationName, email: who.email, locale: who.locale, askedAt: who.createdAt.toISOString() })),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  start(tenant: TenantContext, id: string) {
    return this.asOperator(async () => {
      this.requireChanged(await featureRequests.decide(this.sql, tenant.userId, id, 'start', null));
      return { status: 'IN_TRIAGE' as const };
    });
  }

  reject(tenant: TenantContext, id: string, reason: string | null) {
    return this.asOperator(async () => {
      const change = this.requireChanged(await featureRequests.decide(this.sql, tenant.userId, id, 'reject', reason));
      await this.notify(change.emails, (to) => featureRequestEmails.declined(to, change.title ?? '', reason));
      return { status: 'DECLINED' as const };
    });
  }

  ask(tenant: TenantContext, id: string, question: string) {
    return this.asOperator(async () => {
      const change = this.requireChanged(await featureRequests.decide(this.sql, tenant.userId, id, 'ask', question));
      const replyAddress = this.settings.teamEmail;
      await this.notify(change.emails, (to) => featureRequestEmails.infoRequested(to, change.title ?? '', question, replyAddress, this.settings.appUrl ? new URL('/feature-requests', this.settings.appUrl).toString() : null));
      return { status: 'NEEDS_INFO' as const };
    });
  }

  /** A reply that came by email (a site visitor's) reopens the proposal; a signed-in person's own answer does it themselves. */
  reopen(tenant: TenantContext, id: string, reply: string | null) {
    return this.asOperator(async () => {
      this.requireChanged(await featureRequests.decide(this.sql, tenant.userId, id, 'reopen', reply));
      return { status: 'IN_TRIAGE' as const };
    });
  }

  merge(tenant: TenantContext, id: string, into: string) {
    return this.asOperator(async () => {
      const result = await featureRequests.merge(this.sql, tenant.userId, id, into);
      if (result.outcome === 'not-found') throw new NotFoundException();
      if (result.outcome === 'invalid-state') throw new ConflictException({ code: 'INVALID_STATE' });
      return { status: 'MERGED' as const, supporters: result.supporters };
    });
  }

  /**
   * Approve with the task as Kumar edited it. This records the decision only; the proposal reads as
   * approved to its requesters once the task file exists (the workflow's callback or "Record task").
   */
  approve(tenant: TenantContext, id: string, draft: FeatureTaskDraftInput): Promise<ApproveFeatureRequestView> {
    return this.asOperator(async () => {
      const row = await featureRequests.get(this.sql, tenant.userId, id);
      if (!row) throw new NotFoundException();
      const outcome = await featureRequests.approve(this.sql, tenant.userId, id, draft);
      if (outcome === 'not-found') throw new NotFoundException();
      if (outcome === 'invalid-state') throw new ConflictException({ code: 'INVALID_STATE' });
      return { status: 'APPROVAL_PENDING', ...this.issueFor(row, draft) };
    });
  }

  /** The issue that files the approved task: opened by the operator's own GitHub session, so the API holds no token. */
  private issueFor(row: { id: string; number: number; title: string; description: string }, draft: FeatureTaskDraftInput) {
    const issue = featureTaskIssue({ proposalId: row.id, number: row.number, title: row.title, description: row.description, draft });
    const repo = this.settings.taskRepository;
    const params = new URLSearchParams({ title: issue.title, body: issue.body, labels: 'feature-request,triage-approved' });
    return { issueUrl: repo ? `https://github.com/${repo}/issues/new?${params.toString()}` : null, issueTitle: issue.title, issueBody: issue.body };
  }

  /** Record the task by hand, for when the workflow's callback is not configured. */
  linkTask(tenant: TenantContext, id: string, input: { taskId: string; taskFile: string }) {
    return this.asOperator(async () => {
      const change = await featureRequests.linkTask(this.sql, tenant.userId, id, input.taskId, input.taskFile);
      if (change.outcome === 'not-found') throw new NotFoundException();
      if (change.outcome === 'unchanged') throw new ConflictException({ code: 'INVALID_STATE' });
      await this.notify(change.emails, (to) => featureRequestEmails.approved(to, change.title ?? ''));
      return { status: 'APPROVED' as const };
    });
  }

  ship(tenant: TenantContext, id: string, input: { prUrl: string | null; whatsNewUrl: string | null; shipped: boolean }) {
    return this.asOperator(async () => {
      const change = this.requireChanged(await featureRequests.ship(this.sql, tenant.userId, id, input));
      const whatsNewUrl = input.whatsNewUrl;
      await this.notify(change.emails, (to) => featureRequestEmails.shipped(to, change.title ?? '', whatsNewUrl));
      return { status: input.shipped ? ('SHIPPED' as const) : ('APPROVED' as const) };
    });
  }

  // --- The workflow's callback -----------------------------------------------------------------

  /** The canonical body the workflow signs: the three fields, in this order. */
  static canonicalCallback(input: { proposalId: string; taskId: string; taskFile: string }): string {
    return JSON.stringify({ proposalId: input.proposalId, taskId: input.taskId, taskFile: input.taskFile });
  }

  async taskFiled(input: { proposalId: string; taskId: string; taskFile: string }, signature: string | undefined) {
    const secret = this.settings.callbackSecret;
    if (!secret) throw new NotFoundException();
    const expected = createHmac('sha256', secret).update(FeatureRequestsService.canonicalCallback(input)).digest('hex');
    const given = /^sha256=([0-9a-f]{64})$/.exec(signature ?? '')?.[1];
    if (!given || !timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'))) throw new UnauthorizedException();
    const change = await featureRequests.taskFiled(this.sql, input.proposalId, input.taskId, input.taskFile);
    if (change.outcome === 'not-found') throw new NotFoundException();
    if (change.outcome === 'changed') await this.notify(change.emails, (to) => featureRequestEmails.approved(to, change.title ?? ''));
    return { status: change.outcome === 'changed' ? ('APPROVED' as const) : ('UNCHANGED' as const) };
  }

  // --- Requesters ------------------------------------------------------------------------------

  async mine(tenant: TenantContext, query: { cursor?: string | undefined; limit: number }) {
    const page = await featureRequests.minePage(this.sql, tenant.userId, query);
    return { ...page, items: page.items.map(mine) };
  }

  async reply(tenant: TenantContext, id: string, message: string) {
    if (!(await featureRequests.reply(this.sql, tenant.userId, id, message))) throw new NotFoundException();
    return { status: 'IN_TRIAGE' as const };
  }
}

