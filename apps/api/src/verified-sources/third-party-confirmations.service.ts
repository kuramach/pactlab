import { createHash, randomBytes } from 'node:crypto';
import {
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  ConfirmationAnswerBody,
  ConfirmationConsentBody,
  ConfirmationFormView,
  PageQuery,
  ProposeConfirmationBody,
  ThirdPartyConfirmationsList,
  ThirdPartyConfirmationView,
} from '@pactlab/contracts';
import {
  afterCursor,
  appendAuditEvent,
  executeSyncRun,
  resolveJobContext,
  sha256Hex,
  syncRuns,
  thirdPartyConfirmations,
  toPage,
  withTenant,
  type PrismaClient,
  type TransactionClient,
} from '@pactlab/db';
import { defaultDirectionFor } from '@pactlab/connectors';
import {
  CONFIRMATION_DECLINED_SIGNAL,
  CONFIRMATION_DISAGREED_SIGNAL,
  CONFIRMATION_TOLERANCE,
  THIRD_PARTY_CONFIRMATION_EVIDENCE,
  THIRD_PARTY_CONFIRMATION_PROVIDER,
  canonicalJson,
  confirmationOutcome,
  confirmationExpiry,
  confirmationStatus,
  isCounterpartyRole,
  newId,
  permissionsForDealRole,
  type ConfirmationAnswer,
  type ConfirmationKind,
  type ConfirmationStatus,
  type DealRole,
  type NormalizedEvidence,
  type ProposedFinding,
  type ProviderResponse,
  type TenantContext,
} from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
import { resolveEmailLocale, type EmailLocale } from '../email-login/email-catalog';
import { FindingsService } from '../findings/findings.service';
import { PRISMA } from '../tokens';
import { CONFIRMATION_COPY, confirmationDate, confirmationQuestion } from './confirmation-copy';
import { VERIFIED_SOURCE_DEPENDENCIES, type VerifiedSourceDependencies } from './verified-sources.service';

const CONNECTOR_VERSION = 'third-party-confirmation-1';
/** The public form's path on the web app; the token follows it. */
export const CONFIRMATION_FORM_PATH = '/confirm';
const MAX_EVENTS = 20;

const refused = (code: string, message: string) => new UnprocessableEntityException({ code, message });
const hashToken = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex');
const isoDay = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);

type Row = Awaited<ReturnType<TransactionClient['thirdPartyConfirmation']['findFirstOrThrow']>>;
type Side = 'BUYER' | 'SELLER';

/**
 * Independent confirmations (T-200h, ADR 0078 §3e, decision 6). With the seller's consent, a bank or a key
 * customer answers the buyer directly, bypassing the seller:
 * - the buyer side proposes the figure and the counterparty, and sources the address itself (the seller never
 *   types it, and never sees it);
 * - the seller's party consents, or refuses, per request;
 * - the buyer side sends Pactlab's own email with a single-use form, valid 14 days, in the pact's language;
 * - the answer lands as level-4 evidence for the buyer, with its recorded response; the seller sees the steps.
 * Every step is in the request's own trail and the pact's audit log. Buyer-led pacts only in this slice.
 */
@Injectable()
export class ThirdPartyConfirmationsService {
  private readonly now: () => Date;

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(VERIFIED_SOURCE_DEPENDENCIES) private readonly deps: VerifiedSourceDependencies,
    @Inject(FindingsService) private readonly findings: FindingsService,
  ) {
    this.now = deps.now ?? (() => new Date());
  }

  async list(tenant: TenantContext, dealId: string, query: PageQuery, requestId: string): Promise<ThirdPartyConfirmationsList> {
    const { side, role } = await this.sideOf(tenant, dealId, 'third_party_confirmation.listed', requestId);
    // Answers that reached Pactlab while their evidence could not be written are recorded on the buyer's next read.
    if (side === 'BUYER') await this.catchUp(tenant, dealId, requestId);
    return withTenant(this.prisma, tenant, async (tx) => {
      const where = { dealId };
      const [rows, total] = await Promise.all([
        tx.thirdPartyConfirmation.findMany({
          where: { ...where, ...afterCursor('proposedAt', query.cursor, { asDate: true }) },
          orderBy: [{ proposedAt: 'desc' }, { id: 'desc' }],
          take: query.limit + 1,
        }),
        tx.thirdPartyConfirmation.count({ where }),
      ]);
      const page = rows.slice(0, query.limit);
      // bounded: the trail of the requests on this page, MAX_EVENTS each at most.
      const events = await tx.thirdPartyConfirmationEvent.findMany({
        where: { dealId, confirmationId: { in: page.map((r) => r.id) } },
        orderBy: [{ at: 'asc' }, { id: 'asc' }],
        take: page.length * MAX_EVENTS,
      });
      return {
        ...toPage(rows, query, total, (row) => row.proposedAt, (row) => this.view(row, side, role, events.filter((e) => e.confirmationId === row.id))),
        canPropose: side === 'BUYER' && permissionsForDealRole(role).has('DEAL_WRITE'),
        canEmail: this.deps.email != null,
      };
    });
  }

  async propose(tenant: TenantContext, dealId: string, body: ProposeConfirmationBody, requestId: string): Promise<ThirdPartyConfirmationView> {
    const role = await this.requireBuyer(tenant, dealId, 'third_party_confirmation.requested', requestId);
    const id = newId();
    return withTenant(this.prisma, tenant, async (tx) => {
      const row = await tx.thirdPartyConfirmation.create({
        data: {
          id,
          organizationId: tenant.organizationId,
          dealId,
          kind: body.kind,
          counterpartyName: body.counterpartyName,
          counterpartyEmail: body.counterpartyEmail.trim().toLowerCase(),
          contactSource: body.contactSource,
          asOf: body.kind === 'BANK_BALANCE' ? new Date(`${body.asOf}T00:00:00Z`) : null,
          periodStart: body.kind === 'CUSTOMER_REVENUE' ? new Date(`${body.periodStart}T00:00:00Z`) : null,
          periodEnd: body.kind === 'CUSTOMER_REVENUE' ? new Date(`${body.periodEnd}T00:00:00Z`) : null,
          currency: body.currency,
          statedAmount: body.statedAmount,
          status: 'PROPOSED',
          proposedBy: tenant.userId,
          proposedAt: this.now(),
        },
      });
      const events = [await this.event(tx, tenant, dealId, id, 'REQUESTED')];
      await this.audit(tx, tenant, dealId, 'third_party_confirmation.requested', id, requestId);
      return this.view(row, 'BUYER', role, events);
    });
  }

  async consent(tenant: TenantContext, dealId: string, confirmationId: string, body: ConfirmationConsentBody, requestId: string): Promise<ThirdPartyConfirmationView> {
    const action = body.decision === 'CONSENT' ? 'third_party_confirmation.consented' : 'third_party_confirmation.refused';
    const { side, role } = await this.sideOf(tenant, dealId, action, requestId);
    if (side !== 'SELLER') {
      await this.denied(tenant, dealId, action, requestId);
      throw new ForbiddenException({ code: 'SELLER_PARTY_ONLY', message: "Only the seller's side consents to a confirmation request." });
    }
    return withTenant(this.prisma, tenant, async (tx) => {
      const current = await this.row(tx, dealId, confirmationId);
      if (current.status !== 'PROPOSED') throw refused('ALREADY_DECIDED', 'This request has already been decided.');
      const status = body.decision === 'CONSENT' ? 'CONSENTED' : 'REFUSED';
      const row = await tx.thirdPartyConfirmation.update({
        where: { id: confirmationId },
        data: { status, consentBy: tenant.userId, consentAt: this.now() },
      });
      await this.event(tx, tenant, dealId, confirmationId, status);
      await this.audit(tx, tenant, dealId, action, confirmationId, requestId);
      return this.view(row, side, role, await this.events(tx, dealId, confirmationId));
    });
  }

  /** Sends Pactlab's own email to the address the buyer sourced; the token is shown to no one and stored as its hash. */
  async send(tenant: TenantContext, dealId: string, confirmationId: string, requestId: string): Promise<ThirdPartyConfirmationView> {
    const role = await this.requireBuyer(tenant, dealId, 'third_party_confirmation.sent', requestId);
    const email = this.deps.email;
    if (!email) throw new ServiceUnavailableException({ code: 'EMAIL_NOT_CONFIGURED', message: 'Email delivery is not set up in this environment.' });
    return withTenant(this.prisma, tenant, async (tx) => {
      const current = await this.row(tx, dealId, confirmationId);
      if (current.status === 'PROPOSED') throw refused('CONSENT_REQUIRED', "The seller has not consented to this request yet.");
      if (current.status !== 'CONSENTED') throw refused('NOT_SENDABLE', 'This request cannot be sent.');
      const deal = await tx.deal.findFirstOrThrow({ where: { id: dealId }, select: { targetName: true, name: true, workingLanguage: true } });
      const organization = await tx.organization.findFirstOrThrow({ where: { id: tenant.organizationId }, select: { name: true, defaultLocale: true } });
      const language = resolveEmailLocale(deal.workingLanguage, organization.defaultLocale);
      const token = randomBytes(32).toString('base64url');
      const sentAt = this.now();
      const expiresAt = confirmationExpiry(sentAt);
      const subjectName = deal.targetName || deal.name;
      const row = await tx.thirdPartyConfirmation.update({
        where: { id: confirmationId },
        data: {
          status: 'SENT',
          sentBy: tenant.userId,
          sentAt,
          expiresAt,
          tokenHash: hashToken(token),
          language,
          subjectName,
          requestedByName: organization.name,
        },
      });
      await this.event(tx, tenant, dealId, confirmationId, 'SENT');
      await this.audit(tx, tenant, dealId, 'third_party_confirmation.sent', confirmationId, requestId);
      // Sent inside the transaction: if delivery fails, nothing is recorded as sent and the request can be sent again.
      await email.sender.send(this.message(row, language, `${email.webOrigin}${CONFIRMATION_FORM_PATH}/${token}`));
      return this.view(row, 'BUYER', role, await this.events(tx, dealId, confirmationId));
    });
  }

  async withdraw(tenant: TenantContext, dealId: string, confirmationId: string, requestId: string): Promise<ThirdPartyConfirmationView> {
    const role = await this.requireBuyer(tenant, dealId, 'third_party_confirmation.withdrawn', requestId);
    return withTenant(this.prisma, tenant, async (tx) => {
      const current = await this.row(tx, dealId, confirmationId);
      if (!['PROPOSED', 'CONSENTED', 'SENT'].includes(confirmationStatus(current.status as ConfirmationStatus, current.expiresAt, this.now())))
        throw refused('NOT_WITHDRAWABLE', 'This request can no longer be withdrawn.');
      const row = await tx.thirdPartyConfirmation.update({
        where: { id: confirmationId },
        data: { status: 'WITHDRAWN', endedBy: tenant.userId, endedAt: this.now() },
      });
      await this.event(tx, tenant, dealId, confirmationId, 'WITHDRAWN');
      await this.audit(tx, tenant, dealId, 'third_party_confirmation.withdrawn', confirmationId, requestId);
      return this.view(row, 'BUYER', role, await this.events(tx, dealId, confirmationId));
    });
  }

  // ---------------------------------------------------------------- the signed-out form

  async form(token: string): Promise<ConfirmationFormView> {
    const form = await thirdPartyConfirmations.form(this.prisma, hashToken(token), this.now());
    if (!form) throw new NotFoundException({ code: 'CONFIRMATION_NOT_FOUND', message: 'This link is not valid.' });
    const language = resolveEmailLocale(form.language);
    const copy = CONFIRMATION_COPY[language];
    const subject = form.subjectName ?? '';
    const requestedBy = form.requestedByName ?? '';
    const status = form.status === 'SENT' ? 'OPEN' : form.status === 'ANSWERED' ? 'ANSWERED' : form.status === 'EXPIRED' ? 'EXPIRED' : 'CLOSED';
    return {
      status,
      language,
      copy: {
        title: copy.form.title,
        intro: copy.form.intro(requestedBy, subject),
        question: confirmationQuestion(
          language,
          { kind: form.kind as ConfirmationKind, counterparty: form.counterpartyName, subject, requestedBy, amount: form.statedAmount, asOf: isoDay(form.asOf), periodStart: isoDay(form.periodStart), periodEnd: isoDay(form.periodEnd) },
          form.currency,
        ),
        agree: copy.form.agree,
        disagree: copy.form.disagree,
        decline: copy.form.decline,
        amountLabel: `${copy.form.amountLabel} (${form.currency})`,
        noteLabel: copy.form.noteLabel,
        submit: copy.form.submit,
        closed: copy.form.closed,
        thanks: copy.form.thanks,
        expiresOn: form.expiresAt ? copy.form.expiresOn(confirmationDate(language, form.expiresAt.toISOString())) : '',
      },
    };
  }

  /** The answer, once. Its evidence is written under the requester's own context; failing that, on the buyer's next read. */
  async answer(token: string, body: ConfirmationAnswerBody): Promise<{ recorded: true }> {
    const answered = await thirdPartyConfirmations.answer(this.prisma, {
      tokenHash: hashToken(token),
      answer: body.answer,
      amount: body.answer === 'DISAGREED' ? body.amount : null,
      note: body.note ?? null,
      now: this.now(),
    });
    if (!answered) throw new GoneException({ code: 'CONFIRMATION_CLOSED', message: 'This request can no longer be answered.' });
    for (const userId of [answered.proposedBy, answered.sentBy]) {
      if (!userId) continue;
      try {
        const tenant = await resolveJobContext(this.prisma, { organizationId: answered.organizationId, dealId: answered.dealId, requestedBy: userId });
        await this.recordEvidence(tenant, answered.dealId, answered.id, `answer:${answered.id}`);
        break;
      } catch {
        // The requester left the pact, or the write failed: the next buyer-side read of the list records it.
      }
    }
    return { recorded: true };
  }

  // ---------------------------------------------------------------- evidence

  private async catchUp(tenant: TenantContext, dealId: string, requestId: string): Promise<void> {
    const pending = await withTenant(this.prisma, tenant, async (tx) => {
      const now = this.now();
      // bounded: a pact's requests sent and past their date, or answered and not yet recorded; a handful at most.
      const stale = await tx.thirdPartyConfirmation.findMany({
        where: { dealId, OR: [{ status: 'SENT', expiresAt: { lte: now } }, { status: 'ANSWERED', evidenceItemId: null }] },
        select: { id: true, status: true },
        take: 50,
      });
      for (const row of stale.filter((r) => r.status === 'SENT')) {
        await tx.thirdPartyConfirmation.update({ where: { id: row.id }, data: { status: 'EXPIRED', endedBy: tenant.userId, endedAt: now } });
        await this.event(tx, tenant, dealId, row.id, 'EXPIRED');
        await this.audit(tx, tenant, dealId, 'third_party_confirmation.expired', row.id, requestId);
      }
      return stale.filter((r) => r.status === 'ANSWERED').map((r) => r.id);
    });
    for (const id of pending) await this.recordEvidence(tenant, dealId, id, requestId);
    await this.draftMissing(tenant, dealId, requestId);
  }

  /** Answers recorded as evidence whose draft could not be written then (the requester could not draft). */
  private async draftMissing(tenant: TenantContext, dealId: string, requestId: string): Promise<void> {
    const ids = await withTenant(this.prisma, tenant, async (tx) => {
      // bounded: a pact's answered requests that did not agree; a handful at most.
      const rows = await tx.thirdPartyConfirmation.findMany({
        where: { dealId, status: 'ANSWERED', answer: { in: ['DISAGREED', 'DECLINED'] }, evidenceItemId: { not: null } },
        select: { id: true },
        take: 50,
      });
      if (!rows.length) return [];
      // bounded: at most one draft per row above.
      const drafted = await tx.finding.findMany({
        where: { dealId, fingerprint: { in: rows.map((r) => fingerprintOf(r.id)) } },
        select: { fingerprint: true },
      });
      const done = new Set(drafted.map((f) => f.fingerprint));
      return rows.filter((r) => !done.has(fingerprintOf(r.id))).map((r) => r.id);
    });
    for (const id of ids) await this.draft(tenant, dealId, id, requestId);
  }

  /**
   * A disagreeing answer (beyond the tolerance) or a decline becomes a cited buyer-side draft (T-200m); a person
   * decides what it means. Idempotent per request by its fingerprint. A caller who may not draft leaves it for
   * the next buyer-side read by someone who may.
   */
  private async draft(tenant: TenantContext, dealId: string, confirmationId: string, requestId: string): Promise<void> {
    const row = await withTenant(this.prisma, tenant, (tx) => this.row(tx, dealId, confirmationId));
    if (row.status !== 'ANSWERED' || !row.answer || !row.evidenceItemId) return;
    const proposal = confirmationDraft(row);
    if (!proposal) return;
    try {
      await this.findings.recordProposals(tenant, dealId, [proposal], { kind: 'SYSTEM', component: CONNECTOR_VERSION }, requestId);
    } catch (error) {
      // handled: the draft is written on the next buyer-side read by someone who may draft (draftMissing).
      if (!(error instanceof ForbiddenException) && !(error instanceof NotFoundException)) throw error;
    }
  }

  /**
   * The answer as level-4 evidence of the pact's third-party-confirmation source: one record and the response it
   * came from (SHA-256 of the exact answer), through the sync engine. Buyer-only. Idempotent per request.
   */
  private async recordEvidence(tenant: TenantContext, dealId: string, confirmationId: string, requestId: string): Promise<void> {
    const prepared = await withTenant(this.prisma, tenant, async (tx) => {
      const row = await this.row(tx, dealId, confirmationId);
      if (row.status !== 'ANSWERED' || row.evidenceItemId) return null;
      const found = await tx.connection.findFirst({ where: { dealId, provider: THIRD_PARTY_CONFIRMATION_PROVIDER }, select: { id: true } });
      const connection =
        found ??
        (await tx.connection.create({
          data: {
            organizationId: tenant.organizationId,
            dealId,
            provider: THIRD_PARTY_CONFIRMATION_PROVIDER,
            displayName: 'Independent confirmations (answered by the counterparty)',
            mode: 'LIVE',
            credentialRef: null,
            config: {},
            evidenceVisibility: 'BUYER_ONLY',
            createdBy: tenant.userId,
          },
          select: { id: true },
        }));
      const requested = await syncRuns.request(tx, {
        organizationId: tenant.organizationId,
        dealId,
        connectionId: connection.id,
        connectorVersion: CONNECTOR_VERSION,
        idempotencyKey: `third-party-confirmation:${confirmationId}`,
        requestedBy: tenant.userId,
        correlationId: requestId,
      });
      return { row, connectionId: connection.id, runId: requested.run.id };
    });
    if (!prepared) return;
    const { row } = prepared;
    const canonical = {
      confirmation_id: row.id,
      kind: row.kind,
      counterparty_name: row.counterpartyName,
      subject_name: row.subjectName,
      as_of: isoDay(row.asOf),
      period_start: isoDay(row.periodStart),
      period_end: isoDay(row.periodEnd),
      currency: row.currency,
      stated_amount: row.statedAmount.toString(),
      answer: row.answer,
      answer_amount: row.answerAmount?.toString() ?? null,
      answer_note: row.answerNote,
      answered_at: row.answeredAt?.toISOString() ?? null,
      sent_at: row.sentAt?.toISOString() ?? null,
    };
    const body = canonicalJson(canonical);
    const response: ProviderResponse = {
      key: 'answer',
      provider: THIRD_PARTY_CONFIRMATION_PROVIDER,
      accountRef: row.id,
      endpoint: '/v1/public/third-party-confirmations/answer',
      pulledAt: row.answeredAt?.toISOString() ?? this.now().toISOString(),
      requestId: row.id,
      httpStatus: 200,
      bytes: Buffer.byteLength(body, 'utf8'),
      sha256: sha256Hex(body),
      body,
    };
    const record: NormalizedEvidence = {
      evidenceType: THIRD_PARTY_CONFIRMATION_EVIDENCE,
      sourceSystem: THIRD_PARTY_CONFIRMATION_PROVIDER,
      sourceRecordId: row.id,
      observedAt: response.pulledAt,
      canonical,
      locator: { kind: 'provider_record', system: THIRD_PARTY_CONFIRMATION_PROVIDER, site: dealId, resource: row.kind, id: row.id },
      quote: body,
      responseKey: 'answer',
    };
    await executeSyncRun(
      this.prisma,
      { organizationId: tenant.organizationId, dealId, requestedBy: tenant.userId, syncRunId: prepared.runId },
      { provider: THIRD_PARTY_CONFIRMATION_PROVIDER, version: CONNECTOR_VERSION, pull: async () => ({ records: [record], issues: [], responses: [response] }) },
      { notifySuccess: false },
    );
    await withTenant(this.prisma, tenant, async (tx) => {
      // void-ok: the one record this call just wrote, to link it; nothing is read into a figure.
      const item = await tx.evidenceItem.findFirst({
        where: { dealId, connectionId: prepared.connectionId, sourceRecordId: row.id },
        orderBy: { id: 'desc' },
        select: { id: true },
      });
      if (!item) return;
      const linked = await tx.thirdPartyConfirmation.updateMany({ where: { id: row.id, evidenceItemId: null }, data: { evidenceItemId: item.id } });
      if (linked.count === 0) return;
      await this.event(tx, tenant, dealId, row.id, 'EVIDENCE_RECORDED');
      await this.audit(tx, tenant, dealId, 'third_party_confirmation.evidence_recorded', `${row.id} · evidence ${item.id}`, requestId);
    });
    await this.draft(tenant, dealId, row.id, requestId);
  }

  // ---------------------------------------------------------------- helpers

  private message(row: Row, language: EmailLocale, url: string) {
    const copy = CONFIRMATION_COPY[language];
    const subject = row.subjectName ?? '';
    const requestedBy = row.requestedByName ?? '';
    const question = confirmationQuestion(
      language,
      { kind: row.kind as ConfirmationKind, counterparty: row.counterpartyName, subject, requestedBy, amount: row.statedAmount.toString(), asOf: isoDay(row.asOf), periodStart: isoDay(row.periodStart), periodEnd: isoDay(row.periodEnd) },
      row.currency,
    );
    const expires = copy.expires(confirmationDate(language, (row.expiresAt ?? this.now()).toISOString()));
    const paragraphs = [copy.intro(requestedBy, subject), copy.consented(subject), question];
    return {
      to: row.counterpartyEmail,
      subject: copy.subject(requestedBy, subject),
      text: [copy.heading, '', ...paragraphs, '', `${copy.open}: ${url}`, '', expires, copy.noAccount].join('\n'),
      content: { heading: copy.heading, paragraphs, action: { label: copy.open, url }, footnote: `${expires} ${copy.noAccount}`, reason: copy.reason },
      locale: language,
    };
  }

  private view(row: Row, side: Side, role: DealRole, events: readonly { event: string; at: Date; actorUserId: string | null }[]): ThirdPartyConfirmationView {
    const buyer = side === 'BUYER';
    const status = confirmationStatus(row.status as ConfirmationStatus, row.expiresAt, this.now());
    const write = buyer && permissionsForDealRole(role).has('DEAL_WRITE');
    return {
      id: row.id,
      kind: row.kind as ConfirmationKind,
      counterpartyName: row.counterpartyName,
      counterpartyEmail: buyer ? row.counterpartyEmail : null,
      contactSource: buyer ? row.contactSource : null,
      asOf: isoDay(row.asOf),
      periodStart: isoDay(row.periodStart),
      periodEnd: isoDay(row.periodEnd),
      currency: row.currency,
      statedAmount: row.statedAmount.toString(),
      status,
      proposedAt: row.proposedAt.toISOString(),
      sentAt: row.sentAt?.toISOString() ?? null,
      expiresAt: row.expiresAt?.toISOString() ?? null,
      language: row.language,
      answer:
        buyer && row.answer && row.answeredAt
          ? {
              value: row.answer as ConfirmationAnswer,
              amount: row.answerAmount?.toString() ?? null,
              note: row.answerNote,
              answeredAt: row.answeredAt.toISOString(),
              evidenceItemId: row.evidenceItemId,
              trustLevel: row.evidenceItemId ? 4 : null,
            }
          : null,
      events: events.map((e) => ({ event: e.event, at: e.at.toISOString(), byCounterparty: e.actorUserId === null })),
      canConsent: side === 'SELLER' && status === 'PROPOSED',
      canSend: write && status === 'CONSENTED' && this.deps.email != null,
      canWithdraw: write && ['PROPOSED', 'CONSENTED', 'SENT'].includes(status),
    };
  }

  private async row(tx: TransactionClient, dealId: string, confirmationId: string): Promise<Row> {
    const row = await tx.thirdPartyConfirmation.findFirst({ where: { id: confirmationId, dealId } });
    if (!row) throw new NotFoundException();
    return row;
  }

  private async events(tx: TransactionClient, dealId: string, confirmationId: string) {
    return tx.thirdPartyConfirmationEvent.findMany({ where: { dealId, confirmationId }, orderBy: [{ at: 'asc' }, { id: 'asc' }], take: MAX_EVENTS });
  }

  private async event(tx: TransactionClient, tenant: TenantContext, dealId: string, confirmationId: string, event: string) {
    return tx.thirdPartyConfirmationEvent.create({
      data: { id: newId(), organizationId: tenant.organizationId, dealId, confirmationId, event, actorUserId: tenant.userId, at: this.now() },
    });
  }

  private async audit(tx: TransactionClient, tenant: TenantContext, dealId: string, action: string, targetId: string, requestId: string) {
    await appendAuditEvent(tx, {
      organizationId: tenant.organizationId,
      dealId,
      actorUserId: tenant.userId,
      action,
      targetType: 'third_party_confirmation',
      targetId,
      outcome: 'SUCCEEDED',
      requestId,
    });
  }

  private async denied(tenant: TenantContext, dealId: string, action: string, requestId: string) {
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action, targetType: 'deal', targetId: dealId, outcome: 'DENIED', requestId }),
    );
  }

  /** Which side the caller is on: the buyer side or the seller's party, on a buyer-led pact. Anyone else is refused. */
  private async sideOf(tenant: TenantContext, dealId: string, action: string, requestId: string): Promise<{ side: Side; role: DealRole }> {
    const role = await this.access.require(tenant, dealId, (r) => r !== 'INVESTOR' && r !== 'BIDDER', { action, requestId });
    const deal = await withTenant(this.prisma, tenant, (tx) => tx.deal.findFirst({ where: { id: dealId }, select: { initiatedBy: true } }));
    if (!deal) throw new NotFoundException();
    if (deal.initiatedBy === 'SELLER') throw refused('SELLER_LED_NOT_YET', 'Independent confirmations run on buyer-led pacts for now.');
    return { side: role === 'TARGET_CONTRIBUTOR' ? 'SELLER' : 'BUYER', role };
  }

  private async requireBuyer(tenant: TenantContext, dealId: string, action: string, requestId: string): Promise<DealRole> {
    const { side, role } = await this.sideOf(tenant, dealId, action, requestId);
    if (side !== 'BUYER' || isCounterpartyRole(role) || !permissionsForDealRole(role).has('DEAL_WRITE')) {
      await this.denied(tenant, dealId, action, requestId);
      throw new ForbiddenException({ code: 'BUYER_SIDE_ONLY', message: 'Only the buyer side, with write access, proposes and sends confirmation requests.' });
    }
    return role;
  }
}

const fingerprintOf = (confirmationId: string) => `confirmation:${confirmationId}`;

const KIND_WORDS: Record<ConfirmationKind, string> = {
  BANK_BALANCE: 'balance',
  CUSTOMER_REVENUE: 'revenue',
};

/** The draft an answer asks for, or none (an agreement, or a figure within the tolerance). */
export function confirmationDraft(row: Row): ProposedFinding | null {
  if (!row.answer || !row.evidenceItemId) return null;
  const outcome = confirmationOutcome({
    statedAmount: row.statedAmount.toString(),
    answer: row.answer as ConfirmationAnswer,
    answerAmount: row.answerAmount?.toString() ?? null,
  });
  if (outcome.kind !== 'DISAGREED' && outcome.kind !== 'DECLINED') return null;
  const signal = outcome.kind === 'DISAGREED' ? CONFIRMATION_DISAGREED_SIGNAL : CONFIRMATION_DECLINED_SIGNAL;
  const direction = defaultDirectionFor(THIRD_PARTY_CONFIRMATION_EVIDENCE, signal) ?? (outcome.kind === 'DISAGREED' ? -1 : 0);
  const what = KIND_WORDS[row.kind as ConfirmationKind];
  const when =
    row.kind === 'BANK_BALANCE' ? `at ${isoDay(row.asOf)}` : `from ${isoDay(row.periodStart)} to ${isoDay(row.periodEnd)}`;
  const stated = `${row.currency} ${row.statedAmount.toString()}`;
  const title =
    outcome.kind === 'DISAGREED'
      ? `${row.counterpartyName} did not confirm the stated ${what}`
      : `${row.counterpartyName} declined to confirm the stated ${what}`;
  const description =
    outcome.kind === 'DISAGREED'
      ? `Asked to confirm ${stated} ${when}, ${row.counterpartyName} answered ${row.currency} ${row.answerAmount?.toString() ?? ''} directly to the buyer: a difference of ${row.currency} ${outcome.difference}${outcome.share ? ` (${outcome.share}% of the stated figure)` : ''}, beyond the ${Number(CONFIRMATION_TOLERANCE) * 100}% tolerance.`
      : `Asked to confirm ${stated} ${when}, ${row.counterpartyName} declined to answer. The figure stays unconfirmed by the counterparty; follow it up another way.`;
  return {
    domain: 'FINANCIAL',
    title: title.slice(0, 160),
    description: `${description} An independent confirmation answered on Pactlab's own form (level 4); what it means is for a person to decide.`,
    severity: outcome.kind === 'DISAGREED' ? 'HIGH' : 'MEDIUM',
    confidence: 'HIGH',
    origin: 'HEURISTIC',
    fingerprint: fingerprintOf(row.id),
    evidence: [
      {
        evidenceItemId: row.evidenceItemId,
        documentCitation: null,
        commitSha: null,
        toolName: 'pactlab-confirmations',
        toolVersion: CONNECTOR_VERSION,
        rulesetVersion: null,
        path: null,
        lineStart: null,
        lineEnd: null,
      },
    ],
    pricedRisk: null,
    direction: direction === 1 ? 0 : direction,
  };
}
