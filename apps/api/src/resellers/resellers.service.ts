import { createHash, randomBytes, randomInt } from 'node:crypto';
import { ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { FixturePayoutProvider, type CollectedMoney, type PayoutProvider } from '@pactlab/connectors';
import type { Page, ResellerApplicationInput, ResellerApplicationView, ResellerCustomerView, ResellerLanguageValue, ResellerLedgerLineView, ResellerPayoutView, ResellerPortalView, ResellerTermsView } from '@pactlab/contracts';
import { OperatorRequiredError, resellerCertification, resellers, type LedgerRow, type PrismaClient, type ProgramTermsRow, type ResellerApplicationRow, type ResellerRow, type ResellerStandingValue } from '@pactlab/db';
import {
  accrue,
  attributesNewCustomers,
  balances,
  customerDiscountApplies,
  decideAttribution,
  isResellerMarket,
  payoutConversion,
  periodOf,
  planPayout,
  rateWindow,
  refundMovement,
  RESELLER_MARKETS,
  resellerCode,
  statement,
  type DealRegistration,
  type ExamBank,
  type LedgerEntry,
  type ProgramTerms,
  type TenantContext,
} from '@pactlab/domain';
import type { Logger } from '@pactlab/observability';
import { keyedHash } from '../email-login/client-address';
import type { EmailSender } from '../email-login/email-sender';
import { LOGGER, PRISMA } from '../tokens';
import { agreementFor, type AgreementDocument } from './agreement';
import { resellerEmails } from './reseller-emails';

export const RESELLER_SETTINGS = Symbol('RESELLER_SETTINGS');

export interface ResellerSettings {
  /** Stripe Connect behind its seam. Only the fixture exists until Kumar's approval is recorded (T-093). */
  readonly payouts: PayoutProvider;
  readonly emailSender: EmailSender | null;
  /** The web app, for portal, referral and Connect return links. */
  readonly appOrigin: string;
  readonly hashSecret: string;
  /** Tests move time; everything else reads the wall clock. */
  readonly clock?: () => Date;
  /** The exam banks (T-191): the repo's banks/v<N>.json unless a test supplies its own. */
  readonly examBanks?: ReadonlyMap<number, ExamBank>;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export const toTerms = (row: ProgramTermsRow): ProgramTerms => ({
  version: row.version,
  ratesByCustomerYear: row.rates,
  customerDiscount: { percent: row.discountPercent, months: row.discountMonths },
  clearanceDays: row.clearanceDays,
  dealRegistrationDays: row.registrationDays,
  payoutMinimum: row.payoutMinimum,
});

const termsView = (terms: ProgramTerms): ResellerTermsView => ({
  version: terms.version,
  ratesByCustomerYear: [...terms.ratesByCustomerYear],
  customerDiscount: { ...terms.customerDiscount },
  clearanceDays: terms.clearanceDays,
  dealRegistrationDays: terms.dealRegistrationDays,
  payoutMinimum: { ...terms.payoutMinimum },
});

const ledgerEntry = (row: LedgerRow): LedgerEntry => ({
  id: row.id,
  kind: row.kind,
  paymentId: row.paymentId,
  customerOrgId: row.customerOrgId,
  customerYear: row.customerYear,
  rate: row.rate,
  amount: row.amount,
  currency: row.currency,
  state: row.state,
  at: row.at,
  clearsAt: row.clearsAt,
  payoutId: row.payoutId,
});

const applicationView = (row: ResellerApplicationRow): ResellerApplicationView => ({
  id: row.id,
  firmName: row.firmName,
  contactName: row.contactName,
  email: row.email,
  website: row.website,
  partnerType: row.partnerType,
  country: row.country,
  language: row.language,
  payoutCountry: row.payoutCountry,
  message: row.message,
  status: row.status,
  decisionNote: row.decisionNote,
  createdAt: row.createdAt.toISOString(),
  code: row.code,
});

/**
 * The reseller program (T-093, ADR 0071). Attribution, commissions and payouts are decided by the
 * deterministic engine in @pactlab/domain from Stripe-mirrored money only; this service records and
 * shows them. A reseller sees commerce metadata about tagged customers and never reads a pact.
 */
@Injectable()
export class ResellersService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(RESELLER_SETTINGS) private readonly settings: ResellerSettings,
  ) {}

  private now(): Date {
    return this.settings.clock?.() ?? new Date();
  }

  private async asOperator<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof OperatorRequiredError) throw new ForbiddenException();
      throw error;
    }
  }

  private async terms(version: number | null): Promise<ProgramTerms> {
    const row = await resellers.terms(this.prisma, version);
    if (!row) throw new ServiceUnavailableException({ code: 'RESELLER_TERMS_MISSING' });
    return toTerms(row);
  }

  private async send(message: Parameters<EmailSender['send']>[0]): Promise<void> {
    if (!this.settings.emailSender) return;
    // handled: the decision is already recorded and shown in the console; a failed email is logged for the operator.
    await this.settings.emailSender.send(message).catch((error: unknown) => this.logger.warn({ error: error instanceof Error ? error.name : 'unknown' }, 'reseller.email_failed'));
  }

  // --- Public application ----------------------------------------------------------------------

  /** Always "received": a bot (filled hidden field) or a rate-limited sender learns nothing. */
  async apply(input: ResellerApplicationInput, ip: string): Promise<{ received: true }> {
    if (input.website2) return { received: true };
    const id = await resellers.apply(this.prisma, {
      firmName: input.firmName,
      contactName: input.contactName,
      email: input.email.toLowerCase(),
      website: input.website,
      partnerType: input.partnerType,
      country: input.country,
      language: input.language,
      payoutCountry: input.payoutCountry,
      message: input.message,
      ipHash: keyedHash(this.settings.hashSecret, `reseller-ip:${ip}`),
    });
    if (id) await this.send(resellerEmails.received(input.email.toLowerCase(), input.contactName, input.language));
    return { received: true };
  }

  // --- Operators (T-072 console) ---------------------------------------------------------------

  async applications(tenant: TenantContext, query: { status?: ResellerApplicationRow['status']; country?: string; cursor?: string; limit: number }): Promise<Page<ResellerApplicationView>> {
    return this.asOperator(async () => {
      const page = await resellers.applicationsPage(this.prisma, tenant.userId, { status: query.status ?? null, country: query.country ?? null }, { cursor: query.cursor, limit: query.limit });
      return { ...page, items: page.items.map(applicationView) };
    });
  }

  async decide(tenant: TenantContext, applicationId: string, decision: 'APPROVE' | 'REJECT' | 'REQUEST_INFO', note: string | null) {
    return this.asOperator(async () => {
      const token = decision === 'APPROVE' ? randomBytes(32).toString('base64url') : null;
      let result: Awaited<ReturnType<typeof resellers.decide>> = null;
      // A fresh code on the rare collision with an existing one.
      for (let attempt = 0; attempt < 5 && result === null; attempt += 1) {
        const app = decision === 'APPROVE' ? await this.application(tenant, applicationId) : null;
        const code = app ? resellerCode(app.firmName, (n) => randomInt(n)) : null;
        const payoutCurrency = app ? (isResellerMarket(app.payoutCountry) ? RESELLER_MARKETS[app.payoutCountry].payoutCurrency : 'USD') : null;
        try {
          result = await resellers.decide(this.prisma, tenant.userId, { id: applicationId, decision, note, code, tokenHash: token ? sha256(token) : null, payoutCurrency });
          if (result === null) throw new NotFoundException();
        } catch (error) {
          if (!(error instanceof Error) || !/resellers_code_key|unique/i.test(error.message) || attempt === 4) throw error;
        }
      }
      if (!result) throw new NotFoundException();
      const language = (['en', 'de', 'fr', 'ja'].includes(result.language) ? result.language : 'en') as ResellerLanguageValue;
      if (result.status === 'APPROVED' && token) {
        const link = new URL('/reseller/claim', this.settings.appOrigin);
        link.searchParams.set('token', token);
        await this.send(resellerEmails.approved(result.email, result.contactName, language, link.toString()));
      } else {
        await this.send(resellerEmails.decided(result.email, result.contactName, language, result.status, note));
      }
      return { status: result.status, resellerId: result.resellerId };
    });
  }

  private async application(tenant: TenantContext, id: string): Promise<ResellerApplicationRow> {
    // bounded: the console looks up one application by id inside the first pages of the queue.
    let cursor: string | undefined;
    for (let pages = 0; pages < 20; pages += 1) {
      const page = await resellers.applicationsPage(this.prisma, tenant.userId, { status: null, country: null }, { cursor, limit: 100 });
      const found = page.items.find((row) => row.id === id);
      if (found) return found;
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    throw new NotFoundException();
  }

  async resellerList(tenant: TenantContext, query: { cursor?: string; limit: number }) {
    return this.asOperator(async () => {
      const page = await resellers.adminPage(this.prisma, tenant.userId, query);
      return { ...page, items: page.items.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })) };
    });
  }

  async setStanding(tenant: TenantContext, resellerId: string, standing: ResellerStandingValue) {
    return this.asOperator(async () => ({ changed: await resellers.setStanding(this.prisma, tenant.userId, resellerId, standing) }));
  }

  async reassign(tenant: TenantContext, input: { customerOrganizationId: string; toResellerId: string; reason: string }) {
    return this.asOperator(async () => {
      const ok = await resellers.reassign(this.prisma, tenant.userId, input.customerOrganizationId, input.toResellerId, input.reason);
      if (!ok) throw new UnprocessableEntityException({ code: 'REASSIGN_REFUSED' });
      return { reassigned: true };
    });
  }

  async registrationsForOperators(tenant: TenantContext, query: { status?: 'PENDING' | 'APPROVED' | 'DENIED'; cursor?: string; limit: number }) {
    return this.asOperator(async () => {
      const page = await resellers.registrationsPage(this.prisma, { actor: tenant.userId, resellerId: null, status: query.status ?? null }, query);
      return { ...page, items: page.items.map((row) => ({ ...row, createdAt: row.createdAt.toISOString(), decidedAt: row.decidedAt?.toISOString() ?? null, expiresAt: row.expiresAt?.toISOString() ?? null })) };
    });
  }

  async decideRegistration(tenant: TenantContext, id: string, approve: boolean) {
    return this.asOperator(async () => {
      const terms = await this.terms(null);
      if (!(await resellers.decideRegistration(this.prisma, tenant.userId, id, approve, terms.dealRegistrationDays))) throw new NotFoundException();
      return { decided: true };
    });
  }

  async flags(tenant: TenantContext, query: { cursor?: string; limit: number }) {
    return this.asOperator(async () => {
      const page = await resellers.flagsPage(this.prisma, tenant.userId, query);
      return { ...page, items: page.items.map((row) => ({ ...row, at: row.at.toISOString() })) };
    });
  }

  // --- The reseller's console ------------------------------------------------------------------

  async claim(tenant: TenantContext, token: string): Promise<{ claimed: true }> {
    const id = await resellers.claim(this.prisma, sha256(token), tenant.userId);
    if (!id) throw new NotFoundException();
    return { claimed: true };
  }

  /** The signed-in person's reseller, or 403: the console is the reseller role's only. */
  private async me(tenant: TenantContext): Promise<ResellerRow> {
    const row = await resellers.ofUser(this.prisma, tenant.userId);
    if (!row) throw new ForbiddenException({ code: 'NOT_A_RESELLER' });
    return row;
  }

  async portal(tenant: TenantContext): Promise<ResellerPortalView> {
    const me = await this.me(tenant);
    await resellers.clear(this.prisma, this.now());
    const terms = await this.terms(me.termsVersion);
    const ledger = (await resellers.ledger(this.prisma, me.id)).map(ledgerEntry); // whole-set: balances sum every movement; never returned as a list
    const link = new URL('/r/' + me.code, this.settings.appOrigin);
    const certification = await resellerCertification.state(this.prisma, me.id);
    return {
      reseller: { name: me.name, code: me.code, codeStatus: me.codeStatus, referralLink: link.toString(), standing: me.standing, language: me.language, payoutCurrency: me.payoutCurrency, strategic: me.tier === 'STRATEGIC' },
      terms: termsView(terms),
      agreement: { accepted: me.agreedVersion === me.termsVersion, version: me.termsVersion, locale: me.agreedLocale, acceptedAt: me.agreedAt?.toISOString() ?? null },
      connect: { connected: me.connectAccountId !== null, ready: me.connectReady, enabled: true },
      balances: balances(ledger),
      equityGrant: me.tier === 'STRATEGIC' ? me.equityGrant : null,
      certification: { state: certification?.state ?? 'IN_TRAINING', certifiedVersion: certification?.certifiedVersion ?? null, commerceActive: attributesNewCustomers(certification?.state ?? 'IN_TRAINING') },
    };
  }

  async customers(tenant: TenantContext, query: { cursor?: string; limit: number }): Promise<Page<ResellerCustomerView>> {
    const me = await this.me(tenant);
    const terms = await this.terms(me.termsVersion);
    const page = await resellers.customersPage(this.prisma, me.id, query);
    const now = this.now();
    return {
      ...page,
      items: page.items.map((row) => {
        const window = rateWindow(terms, row.firstCollectedAt, now);
        return {
          organizationId: row.organizationId,
          name: row.name,
          source: row.source,
          selfDealing: row.selfDealing,
          taggedAt: row.taggedAt.toISOString(),
          firstCollectedAt: row.firstCollectedAt?.toISOString() ?? null,
          collected: row.collected,
          rate: window ? { year: window.year, rate: row.selfDealing ? '0' : window.rate, until: window.until?.toISOString() ?? null, ended: window.ended } : null,
        };
      }),
    };
  }

  /** The month's statement: every ledger movement itemized, and the payouts made. */
  async statement(tenant: TenantContext, period: string | null) {
    const me = await this.me(tenant);
    await resellers.clear(this.prisma, this.now());
    const rows = await resellers.ledger(this.prisma, me.id); // whole-set: a statement period is a filter over the ledger
    const month = period ?? periodOf(this.now());
    const names = new Map(rows.map((row) => [row.customerOrgId, row.customerName]));
    const payouts = (await resellers.payouts(this.prisma, me.id)).filter((p) => p.status === 'PAID' && p.settledAt);
    const result = statement({
      period: month,
      entries: rows.map(ledgerEntry),
      customerName: (id) => names.get(id) ?? '',
      charges: new Map(rows.map((row) => [row.paymentId, row.charge])),
      payouts: payouts.map((p) => ({
        id: p.id,
        at: p.settledAt as Date,
        ...payoutConversion(p.amount, p.currency, p.payoutCurrency ?? p.currency, p.fxRate && p.fxDate ? { rate: p.fxRate, date: p.fxDate } : null),
        payoutAmount: p.payoutAmount ?? p.amount,
      })),
    });
    const clears = new Map(rows.map((row) => [row.id, row.clearsAt]));
    const lines: ResellerLedgerLineView[] = result.lines.map((line) => {
      return {
        id: line.id,
        at: line.at.toISOString(),
        customer: line.customer,
        kind: line.kind,
        charge: line.charge ? { amount: line.charge, currency: line.currency } : null,
        customerYear: line.customerYear,
        rate: line.rate,
        amount: { amount: line.amount, currency: line.currency },
        state: line.state,
        clearsAt: (clears.get(line.id) ?? line.at).toISOString(),
      };
    });
    return { period: month, lines, totals: result.totals, payouts: result.payouts.map((p) => ({ ...p, at: p.at.toISOString() })) };
  }

  async payouts(tenant: TenantContext): Promise<{ items: ResellerPayoutView[] }> {
    const me = await this.me(tenant);
    const rows = await resellers.payouts(this.prisma, me.id);
    return {
      items: rows.map((p) => ({
        id: p.id,
        amount: { amount: p.amount, currency: p.currency },
        payout: p.payoutAmount && p.payoutCurrency ? { amount: p.payoutAmount, currency: p.payoutCurrency } : null,
        fx: p.fxRate && p.fxDate ? { rate: p.fxRate, date: p.fxDate } : null,
        status: p.status,
        requestedAt: p.requestedAt.toISOString(),
        settledAt: p.settledAt?.toISOString() ?? null,
      })),
    };
  }

  async events(tenant: TenantContext, query: { cursor?: string; limit: number }) {
    const me = await this.me(tenant);
    const page = await resellers.eventsPage(this.prisma, me.id, query);
    return { ...page, items: page.items.map((row) => ({ ...row, at: row.at.toISOString() })) };
  }

  async agreement(tenant: TenantContext, locale: ResellerLanguageValue | null): Promise<AgreementDocument> {
    const me = await this.me(tenant);
    return agreementFor(await this.terms(me.termsVersion), locale ?? me.language);
  }

  async accept(tenant: TenantContext, locale: ResellerLanguageValue, version: number): Promise<{ accepted: true }> {
    const me = await this.me(tenant);
    if (version !== me.termsVersion) throw new UnprocessableEntityException({ code: 'AGREEMENT_VERSION_CHANGED' });
    const document = agreementFor(await this.terms(me.termsVersion), locale);
    if (!(await resellers.accept(this.prisma, tenant.userId, me.id, version, locale, document.sha256))) throw new ForbiddenException();
    return { accepted: true };
  }

  async registrations(tenant: TenantContext, query: { status?: 'PENDING' | 'APPROVED' | 'DENIED'; cursor?: string; limit: number }) {
    const me = await this.me(tenant);
    const page = await resellers.registrationsPage(this.prisma, { actor: null, resellerId: me.id, status: query.status ?? null }, query);
    return { ...page, items: page.items.map((row) => ({ ...row, createdAt: row.createdAt.toISOString(), decidedAt: row.decidedAt?.toISOString() ?? null, expiresAt: row.expiresAt?.toISOString() ?? null })) };
  }

  async register(tenant: TenantContext, input: { prospectName: string; prospectDomain: string; note: string }) {
    const me = await this.me(tenant);
    // Registering a prospect is commerce: only a certified reseller (T-191).
    if (!attributesNewCustomers((await resellerCertification.state(this.prisma, me.id))?.state ?? 'IN_TRAINING')) throw new UnprocessableEntityException({ code: 'CERTIFICATION_REQUIRED' });
    const id = await resellers.createRegistration(this.prisma, tenant.userId, me.id, input);
    if (!id) throw new ForbiddenException();
    return { id };
  }

  // --- Stripe Connect payouts (fixture until approved) -----------------------------------------

  async connectStart(tenant: TenantContext): Promise<{ url: string }> {
    const me = await this.me(tenant);
    if (me.agreedVersion !== me.termsVersion) throw new UnprocessableEntityException({ code: 'AGREEMENT_NOT_ACCEPTED' });
    const { accountId } = me.connectAccountId ? { accountId: me.connectAccountId } : await this.settings.payouts.createAccount({ resellerId: me.id, country: me.country, payoutCurrency: me.payoutCurrency });
    if (!me.connectAccountId) await resellers.setConnect(this.prisma, me.id, accountId, false);
    const back = new URL('/reseller', this.settings.appOrigin);
    back.searchParams.set('connect', 'returned');
    return this.settings.payouts.onboardingLink(accountId, back.toString(), new URL('/reseller', this.settings.appOrigin).toString());
  }

  /** After onboarding: ask the provider whether the account can be paid. */
  async connectRefresh(tenant: TenantContext): Promise<{ ready: boolean }> {
    const me = await this.me(tenant);
    if (!me.connectAccountId) return { ready: false };
    const account = await this.settings.payouts.account(me.connectAccountId);
    const ready = account?.payoutsEnabled === true;
    if (ready !== me.connectReady) await resellers.setConnect(this.prisma, me.id, me.connectAccountId, ready);
    return { ready };
  }

  fixturePayouts(): FixturePayoutProvider | null {
    return this.settings.payouts instanceof FixturePayoutProvider ? this.settings.payouts : null;
  }

  async fixtureCompleteOnboarding(tenant: TenantContext): Promise<{ ready: boolean }> {
    const me = await this.me(tenant);
    const fixture = this.fixturePayouts();
    if (!fixture || !me.connectAccountId || !fixture.completeOnboarding(me.connectAccountId)) throw new NotFoundException();
    return this.connectRefresh(tenant);
  }

  /** Self-serve: the whole payable balance in one accrual currency, above the agreed minimum. */
  async payout(tenant: TenantContext, currency: string): Promise<ResellerPayoutView> {
    const me = await this.me(tenant);
    if (me.standing === 'TERMINATED_FOR_CAUSE') throw new ForbiddenException({ code: 'PAYOUTS_STOPPED' });
    if (!me.connectAccountId || !me.connectReady) throw new UnprocessableEntityException({ code: 'CONNECT_NOT_READY' });
    await resellers.clear(this.prisma, this.now());
    const terms = await this.terms(me.termsVersion);
    const ledger = (await resellers.ledger(this.prisma, me.id)).map(ledgerEntry); // whole-set: the plan settles every payable movement
    const plan = planPayout(terms, ledger, currency);
    if (!plan.ok) throw new UnprocessableEntityException({ code: `PAYOUT_${plan.refusal}` });
    const payoutId = await resellers.payoutBegin(this.prisma, tenant.userId, me.id, currency, plan.amount, plan.entryIds);
    if (!payoutId) throw new UnprocessableEntityException({ code: 'PAYOUT_IN_PROGRESS' });
    try {
      const transfer = await this.settings.payouts.transfer({ accountId: me.connectAccountId, amount: plan.amount, currency, idempotencyKey: `reseller-payout:${payoutId}` });
      await resellers.payoutFinish(this.prisma, { payoutId, entryIds: plan.entryIds, transferId: transfer.transferId, payoutAmount: transfer.payoutAmount, payoutCurrency: transfer.payoutCurrency, rate: transfer.fx?.rate ?? null, rateDate: transfer.fx?.date ?? null, failed: false });
      return {
        id: payoutId,
        amount: { amount: plan.amount, currency },
        payout: { amount: transfer.payoutAmount, currency: transfer.payoutCurrency },
        fx: transfer.fx,
        status: 'PAID',
        requestedAt: this.now().toISOString(),
        settledAt: this.now().toISOString(),
      };
    } catch (error) {
      await resellers.payoutFinish(this.prisma, { payoutId, entryIds: [], transferId: null, payoutAmount: null, payoutCurrency: null, rate: null, rateDate: null, failed: true });
      this.logger.warn({ error: error instanceof Error ? error.name : 'unknown' }, 'reseller.payout_failed');
      throw new ServiceUnavailableException({ code: 'PAYOUT_FAILED' });
    }
  }

  // --- Customers: attribution and the discount -------------------------------------------------

  /**
   * Decide the organization's tag (a code entered at checkout or the billing page, or a live deal
   * registration). The first valid tag wins and locks; anything an admin should see is flagged.
   */
  async attribute(customerOrgId: string, code: string | null, actor: string | null): Promise<'TAGGED' | 'ALREADY_TAGGED' | 'SELF_DEALING' | 'NONE'> {
    const context = await resellers.tagContext(this.prisma, customerOrgId, code);
    if (!context) return 'NONE';
    const registrations: DealRegistration[] = context.registrations.map((r) => ({ id: r.id, resellerId: r.resellerId, status: r.status, prospectDomain: r.prospectDomain, approvedAt: r.approvedAt ? new Date(r.approvedAt) : null, expiresAt: r.expiresAt ? new Date(r.expiresAt) : null, active: r.active !== false }));
    const principals = new Map(context.principals.map((p) => [p.resellerId, p]));
    // A registration tags a prospect who signed up inside its window: the organization's creation is the signup.
    const outcome = decideAttribution({
      existing: context.existingReseller ? { resellerId: context.existingReseller, source: context.existingSource as 'CODE' } : null,
      code: code && context.codeReseller ? { resellerId: context.codeReseller, valid: context.codeValid, via: 'CODE' } : null,
      registrations,
      customer: { organizationId: customerOrgId, emailDomain: context.ownerDomains[0] ?? '', ownerUserIds: context.ownerUserIds, at: context.customerCreatedAt },
      principals: (resellerId) => principals.get(resellerId) ?? { resellerId, userIds: [], organizationIds: [] },
    });
    // The domain checks one domain; an organization whose owners use several is checked for each.
    if (outcome.outcome === 'NONE' && !code && context.ownerDomains.length > 1) {
      for (const domain of context.ownerDomains.slice(1)) {
        const retry = decideAttribution({ existing: null, code: null, registrations, customer: { organizationId: customerOrgId, emailDomain: domain, ownerUserIds: context.ownerUserIds, at: context.customerCreatedAt }, principals: (id) => principals.get(id) ?? { resellerId: id, userIds: [], organizationIds: [] } });
        if (retry.outcome !== 'NONE') return this.record(customerOrgId, retry, actor);
      }
    }
    if (code && !context.codeReseller && !context.existingReseller) await resellers.flag(this.prisma, null, actor, 'INVALID_CODE', customerOrgId, {});
    return this.record(customerOrgId, outcome, actor);
  }

  private async record(customerOrgId: string, outcome: ReturnType<typeof decideAttribution>, actor: string | null) {
    if (outcome.flag && outcome.flag !== 'SELF_DEALING') await resellers.flag(this.prisma, 'resellerId' in outcome ? outcome.resellerId : null, actor, outcome.flag, customerOrgId, {});
    if (outcome.outcome === 'TAGGED') {
      await resellers.tag(this.prisma, { customerOrgId, resellerId: outcome.resellerId, source: outcome.source, registrationId: outcome.registrationId, selfDealing: false, actor });
      return 'TAGGED' as const;
    }
    if (outcome.outcome === 'SELF_DEALING') {
      // Recorded (it locks, and earns nothing), and flagged for an admin.
      await resellers.tag(this.prisma, { customerOrgId, resellerId: outcome.resellerId, source: 'CODE', registrationId: null, selfDealing: true, actor });
      return 'SELF_DEALING' as const;
    }
    return outcome.outcome;
  }

  /** The customer's billing page: their partner, if any, and whether the first-year discount still applies. */
  async customerView(customerOrgId: string): Promise<{ tagged: boolean; partner: string | null; discount: { percent: string; months: number } | null }> {
    const attribution = await resellers.attributionOf(this.prisma, customerOrgId);
    if (!attribution || attribution.selfDealing) return { tagged: attribution !== null, partner: attribution && !attribution.selfDealing ? attribution.resellerName : null, discount: null };
    const terms = await this.terms(attribution.termsVersion);
    return { tagged: true, partner: attribution.resellerName, discount: customerDiscountApplies(terms, attribution.firstCollectedAt, this.now()) ? { ...terms.customerDiscount } : null };
  }

  /** What checkout applies: the first-year discount of the terms the customer was tagged under. */
  async checkoutDiscount(customerOrgId: string): Promise<{ termsVersion: number; percent: string; months: number; promotionCodeId: string | null } | null> {
    await this.attribute(customerOrgId, null, null);
    const attribution = await resellers.attributionOf(this.prisma, customerOrgId);
    if (!attribution || attribution.selfDealing) return null;
    const row = await resellers.terms(this.prisma, attribution.termsVersion);
    if (!row) return null;
    const terms = toTerms(row);
    if (!customerDiscountApplies(terms, attribution.firstCollectedAt, this.now()) || terms.customerDiscount.percent === '0') return null;
    return { termsVersion: terms.version, percent: terms.customerDiscount.percent, months: terms.customerDiscount.months, promotionCodeId: row.stripePromotionCodeId };
  }

  async rememberPromotion(termsVersion: number, promotionCodeId: string): Promise<void> {
    await resellers.setTermsPromotion(this.prisma, termsVersion, promotionCodeId);
  }

  // --- Money from Stripe (verified events only) ------------------------------------------------

  /** A payment Stripe collected from an organization: accrue at the customer's current year. */
  async onCollected(customerOrgId: string, reference: string, money: CollectedMoney): Promise<void> {
    await this.attribute(customerOrgId, null, null);
    const payment = await resellers.recordPayment(this.prisma, { customerOrgId, reference, paymentIntentId: money.paymentIntentId, amount: money.amount, currency: money.currency, at: money.at });
    if (!payment) return;
    const attribution = await resellers.attributionOf(this.prisma, customerOrgId);
    if (!attribution) return;
    const terms = await this.terms(attribution.termsVersion);
    const accrual = accrue(
      terms,
      {
        resellerId: attribution.resellerId,
        customerOrgId,
        firstCollectedAt: payment.firstCollectedAt,
        selfDealing: attribution.selfDealing,
        standing: attribution.standing,
        terminatedAt: attribution.standing === 'TERMINATED_FOR_CAUSE' ? attribution.standingChangedAt : null,
      },
      { id: payment.paymentId, customerOrgId, collectedAt: money.at, amount: money.amount, currency: money.currency },
    );
    if (!accrual.earns) {
      if (accrual.reason === 'SELF_DEALING') await resellers.flag(this.prisma, attribution.resellerId, null, 'SELF_DEALING', customerOrgId, { payment: payment.paymentId });
      return;
    }
    await resellers.addLedger(this.prisma, {
      resellerId: attribution.resellerId,
      paymentId: payment.paymentId,
      kind: 'COMMISSION',
      customerYear: accrual.customerYear,
      rate: accrual.rate,
      amount: accrual.amount,
      currency: accrual.currency,
      state: 'ACCRUED',
      at: money.at,
      clearsAt: accrual.clearsAt,
      sourceKey: `commission:${payment.paymentId}`,
    });
  }

  /** A refund: reverse before payout, claw back after. `refundedTotal` is Stripe's cumulative figure. */
  async onRefunded(eventId: string, paymentIntentId: string | null, refundedTotal: string, at: Date): Promise<void> {
    if (!paymentIntentId) return;
    const refund = await resellers.recordRefund(this.prisma, paymentIntentId, refundedTotal);
    if (!refund) return;
    const rows = await resellers.ledger(this.prisma, refund.resellerId, refund.paymentId); // bounded: one payment's commission and its reversals
    const original = rows.find((row) => row.kind === 'COMMISSION');
    if (!original) return;
    const movement = refundMovement(ledgerEntry(original), refund.delta, at, '');
    await resellers.addLedger(this.prisma, {
      resellerId: refund.resellerId,
      paymentId: refund.paymentId,
      kind: movement.kind,
      customerYear: movement.customerYear,
      rate: movement.rate,
      amount: movement.amount,
      currency: movement.currency,
      state: movement.state,
      at,
      clearsAt: movement.clearsAt,
      sourceKey: `refund:${eventId}`,
    });
  }
}
