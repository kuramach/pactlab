import { asApp } from './auth-role';
import type { PrismaClient } from './client';
import { OperatorRequiredError } from './ops';
import { decodeCursor, encodeCursor, type PageRequest, type PageResult } from './pagination';

/**
 * The reseller program (T-093, ADR 0071), behind pactlab_billing SECURITY DEFINER functions. Amounts come
 * back as decimal strings. Nothing here reads a deal: a reseller sees commerce metadata only.
 */

export type ResellerStandingValue = 'ACTIVE' | 'EXITED' | 'TERMINATED_FOR_CAUSE';
export type ResellerApplicationStatus = 'SUBMITTED' | 'NEEDS_INFO' | 'APPROVED' | 'REJECTED';
export type LedgerStateValue = 'ACCRUED' | 'PAYABLE' | 'PAID';
export type LedgerKindValue = 'COMMISSION' | 'REVERSAL' | 'CLAWBACK';

export interface ProgramTermsRow {
  version: number;
  rates: string[];
  discountPercent: string;
  discountMonths: number;
  clearanceDays: number;
  registrationDays: number;
  payoutMinimum: Record<string, string>;
  stripePromotionCodeId: string | null;
}

export interface ResellerApplicationRow {
  id: string;
  firmName: string;
  contactName: string;
  email: string;
  website: string | null;
  partnerType: string;
  country: string;
  language: string;
  payoutCountry: string;
  message: string;
  status: ResellerApplicationStatus;
  decisionNote: string | null;
  decidedAt: Date | null;
  createdAt: Date;
  resellerId: string | null;
  code: string | null;
}

export interface ResellerRow {
  id: string;
  name: string;
  code: string;
  codeStatus: 'ACTIVE' | 'REVOKED';
  tier: 'STANDARD' | 'STRATEGIC';
  equityGrant: Record<string, unknown> | null;
  standing: ResellerStandingValue;
  termsVersion: number;
  country: string;
  language: 'en' | 'de' | 'fr' | 'ja';
  payoutCurrency: string;
  connectAccountId: string | null;
  connectReady: boolean;
  agreedVersion: number | null;
  agreedLocale: string | null;
  agreedAt: Date | null;
}

export interface TagContextRow {
  existingReseller: string | null;
  existingSource: string | null;
  codeReseller: string | null;
  codeValid: boolean;
  customerCreatedAt: Date;
  ownerUserIds: string[];
  ownerDomains: string[];
  registrations: { id: string; resellerId: string; status: 'APPROVED'; prospectDomain: string; approvedAt: string | null; expiresAt: string | null; active?: boolean }[];
  principals: { resellerId: string; userIds: string[]; organizationIds: string[] }[];
}

export interface LedgerRow {
  id: string;
  kind: LedgerKindValue;
  paymentId: string;
  customerOrgId: string;
  customerName: string;
  customerYear: number;
  rate: string;
  amount: string;
  currency: string;
  state: LedgerStateValue;
  at: Date;
  clearsAt: Date;
  payoutId: string | null;
  charge: string;
}

export interface PayoutRow {
  id: string;
  amount: string;
  currency: string;
  payoutAmount: string | null;
  payoutCurrency: string | null;
  fxRate: string | null;
  fxDate: string | null;
  status: 'PENDING' | 'PAID' | 'FAILED';
  requestedAt: Date;
  settledAt: Date | null;
}

async function asOperator<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const failure = error as { code?: string; meta?: { code?: string }; message?: string };
    if (failure.code === '42501' || failure.meta?.code === '42501' || /\b42501\b|operator required/i.test(String(failure.message))) throw new OperatorRequiredError();
    throw error;
  }
}

const date = (value: unknown) => (value ? new Date(value as string) : null);
const trimDecimal = (value: unknown) => (value === null || value === undefined ? null : String(value));

function page<T>(rows: Record<string, unknown>[], request: PageRequest, map: (row: Record<string, unknown>) => T, keyField: string, idField = 'id'): PageResult<T> {
  const items = rows.slice(0, request.limit);
  const last = items.at(-1);
  return {
    items: items.map(map),
    nextCursor: last && rows.length > request.limit ? encodeCursor(new Date(last[keyField] as string), String(last[idField])) : null,
    total: Number(rows[0]?.['total'] ?? 0),
    limit: request.limit,
  };
}

function after(request: PageRequest): { at: Date | null; id: string | null } {
  const position = decodeCursor(request.cursor);
  const at = position && typeof position.key === 'string' ? new Date(position.key) : null;
  return { at, id: at && position ? position.id : null };
}

const applicationRow = (row: Record<string, unknown>): ResellerApplicationRow => ({
  id: row['id'] as string,
  firmName: row['firm_name'] as string,
  contactName: row['contact_name'] as string,
  email: row['email'] as string,
  website: (row['website'] as string | null) ?? null,
  partnerType: row['partner_type'] as string,
  country: row['country'] as string,
  language: row['language'] as string,
  payoutCountry: row['payout_country'] as string,
  message: row['message'] as string,
  status: row['status'] as ResellerApplicationStatus,
  decisionNote: (row['decision_note'] as string | null) ?? null,
  decidedAt: date(row['decided_at']),
  createdAt: new Date(row['created_at'] as string),
  resellerId: (row['reseller_id'] as string | null) ?? null,
  code: (row['code'] as string | null) ?? null,
});

export const resellers = {
  async terms(prisma: PrismaClient, version: number | null): Promise<ProgramTermsRow | null> {
    const [row] = await asApp(prisma, (tx) => tx.$queryRaw<Record<string, unknown>[]>`SELECT * FROM app_reseller_terms(${version}::integer)`);
    if (!row) return null;
    return {
      version: row['version'] as number,
      rates: (row['rates'] as string[]).map((rate) => rate.replace(/\.?0+$/, '')),
      discountPercent: (row['discount_percent'] as string).replace(/\.?0+$/, ''),
      discountMonths: row['discount_months'] as number,
      clearanceDays: row['clearance_days'] as number,
      registrationDays: row['registration_days'] as number,
      payoutMinimum: row['payout_minimum'] as Record<string, string>,
      stripePromotionCodeId: (row['stripe_promotion_code_id'] as string | null) ?? null,
    };
  },

  async setTermsPromotion(prisma: PrismaClient, version: number, promotionCodeId: string): Promise<void> {
    await asApp(prisma, (tx) => tx.$executeRaw`SELECT app_reseller_terms_set_promotion(${version}::integer, ${promotionCodeId})`);
  },

  /** Null when rate limited. */
  async apply(prisma: PrismaClient, input: { firmName: string; contactName: string; email: string; website: string | null; partnerType: string; country: string; language: string; payoutCountry: string; message: string; ipHash: string }): Promise<string | null> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<{ id: string | null }[]>`
        SELECT app_reseller_apply(${input.firmName}, ${input.contactName}, ${input.email}, ${input.website}, ${input.partnerType}, ${input.country}, ${input.language},
                                  ${input.payoutCountry}, ${input.message}, ${input.ipHash})::text AS id`,
    );
    return row?.id ?? null;
  },

  async applicationsPage(prisma: PrismaClient, actor: string, filter: { status: ResellerApplicationStatus | null; country: string | null }, request: PageRequest): Promise<PageResult<ResellerApplicationRow>> {
    const position = after(request);
    const rows = await asOperator(() => asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`
        SELECT id::text, firm_name, contact_name, email, website, partner_type, country, language, payout_country, message, status, decision_note, decided_at, created_at,
               reseller_id::text, code, total
          FROM app_reseller_applications_page(${actor}::uuid, ${filter.status}, ${filter.country}, ${position.at}::timestamptz, ${position.id}::uuid, ${request.limit + 1}::int)`,
    ));
    return page(rows, request, applicationRow, 'created_at');
  },

  async decide(prisma: PrismaClient, actor: string, input: { id: string; decision: 'APPROVE' | 'REJECT' | 'REQUEST_INFO'; note: string | null; code: string | null; tokenHash: string | null; payoutCurrency: string | null }) {
    const [row] = await asOperator(() => asApp(prisma, (tx) =>
      tx.$queryRaw<{ reseller_id: string | null; email: string; contact_name: string; language: string; status: ResellerApplicationStatus }[]>`
        SELECT reseller_id::text, email, contact_name, language, status
          FROM app_reseller_application_decide(${actor}::uuid, ${input.id}::uuid, ${input.decision}, ${input.note}, ${input.code}, ${input.tokenHash}, ${input.payoutCurrency})`,
    ));
    return row ? { resellerId: row.reseller_id, email: row.email, contactName: row.contact_name, language: row.language, status: row.status } : null;
  },

  async claim(prisma: PrismaClient, tokenHash: string, userId: string): Promise<string | null> {
    const [row] = await asApp(prisma, (tx) => tx.$queryRaw<{ id: string | null }[]>`SELECT app_reseller_claim(${tokenHash}, ${userId}::uuid)::text AS id`);
    return row?.id ?? null;
  },

  async ofUser(prisma: PrismaClient, userId: string): Promise<ResellerRow | null> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`
        SELECT id::text, name, code, code_status, tier, equity_grant, standing, terms_version, country, language, payout_currency, connect_account_id, connect_ready,
               agreed_version, agreed_locale, agreed_at FROM app_reseller_of_user(${userId}::uuid)`,
    );
    if (!row) return null;
    return {
      id: row['id'] as string,
      name: row['name'] as string,
      code: row['code'] as string,
      codeStatus: row['code_status'] as ResellerRow['codeStatus'],
      tier: row['tier'] as ResellerRow['tier'],
      equityGrant: (row['equity_grant'] as Record<string, unknown> | null) ?? null,
      standing: row['standing'] as ResellerStandingValue,
      termsVersion: row['terms_version'] as number,
      country: row['country'] as string,
      language: row['language'] as ResellerRow['language'],
      payoutCurrency: row['payout_currency'] as string,
      connectAccountId: (row['connect_account_id'] as string | null) ?? null,
      connectReady: row['connect_ready'] === true,
      agreedVersion: (row['agreed_version'] as number | null) ?? null,
      agreedLocale: (row['agreed_locale'] as string | null) ?? null,
      agreedAt: date(row['agreed_at']),
    };
  },

  async accept(prisma: PrismaClient, userId: string, resellerId: string, version: number, locale: string, sha256: string): Promise<boolean> {
    const [row] = await asApp(prisma, (tx) => tx.$queryRaw<{ ok: boolean }[]>`SELECT app_reseller_accept(${userId}::uuid, ${resellerId}::uuid, ${version}::integer, ${locale}, ${sha256}) AS ok`);
    return row?.ok === true;
  },

  async tagContext(prisma: PrismaClient, customerOrgId: string, code: string | null): Promise<TagContextRow | null> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`
        SELECT existing_reseller::text, existing_source, code_reseller::text, code_valid, customer_created_at, owner_user_ids::text[], owner_domains, registrations, principals
          FROM app_reseller_tag_context(${customerOrgId}::uuid, ${code})`,
    );
    if (!row) return null;
    return {
      existingReseller: (row['existing_reseller'] as string | null) ?? null,
      existingSource: (row['existing_source'] as string | null) ?? null,
      codeReseller: (row['code_reseller'] as string | null) ?? null,
      codeValid: row['code_valid'] === true,
      customerCreatedAt: new Date(row['customer_created_at'] as string),
      ownerUserIds: (row['owner_user_ids'] as string[]) ?? [],
      ownerDomains: (row['owner_domains'] as string[]) ?? [],
      registrations: (row['registrations'] as TagContextRow['registrations']) ?? [],
      principals: (row['principals'] as TagContextRow['principals']) ?? [],
    };
  },

  async tag(prisma: PrismaClient, input: { customerOrgId: string; resellerId: string; source: string; registrationId: string | null; selfDealing: boolean; actor: string | null }): Promise<boolean> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<{ ok: boolean }[]>`SELECT app_reseller_tag(${input.customerOrgId}::uuid, ${input.resellerId}::uuid, ${input.source}, ${input.registrationId}::uuid, ${input.selfDealing}, ${input.actor}::uuid) AS ok`,
    );
    return row?.ok === true;
  },

  async flag(prisma: PrismaClient, resellerId: string | null, actor: string | null, flag: string, target: string, detail: Record<string, unknown>): Promise<void> {
    await asApp(prisma, (tx) => tx.$executeRaw`SELECT app_reseller_flag(${resellerId}::uuid, ${actor}::uuid, ${flag}, ${target}, ${JSON.stringify(detail)}::jsonb)`);
  },

  async attributionOf(prisma: PrismaClient, customerOrgId: string) {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`
        SELECT reseller_id::text, reseller_name, source, self_dealing, first_collected_at, terms_version, standing, standing_changed_at FROM app_reseller_attribution_of(${customerOrgId}::uuid)`,
    );
    if (!row) return null;
    return {
      resellerId: row['reseller_id'] as string,
      resellerName: row['reseller_name'] as string,
      source: row['source'] as string,
      selfDealing: row['self_dealing'] === true,
      firstCollectedAt: date(row['first_collected_at']),
      termsVersion: row['terms_version'] as number,
      standing: row['standing'] as ResellerStandingValue,
      standingChangedAt: date(row['standing_changed_at']),
    };
  },

  async recordPayment(prisma: PrismaClient, input: { customerOrgId: string; reference: string; paymentIntentId: string | null; amount: string; currency: string; at: Date }) {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<{ payment_id: string; reseller_id: string; first_collected_at: Date }[]>`
        SELECT payment_id::text, reseller_id::text, first_collected_at
          FROM app_reseller_payment_record(${input.customerOrgId}::uuid, ${input.reference}, ${input.paymentIntentId}, ${input.amount}::numeric, ${input.currency}, ${input.at}::timestamptz)`,
    );
    return row ? { paymentId: row.payment_id, resellerId: row.reseller_id, firstCollectedAt: new Date(row.first_collected_at) } : null;
  },

  async recordRefund(prisma: PrismaClient, paymentIntentId: string, refundedTotal: string) {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<{ payment_id: string; reseller_id: string; delta: string; currency: string }[]>`
        SELECT payment_id::text, reseller_id::text, delta, currency FROM app_reseller_refund_record(${paymentIntentId}, ${refundedTotal}::numeric)`,
    );
    return row ? { paymentId: row.payment_id, resellerId: row.reseller_id, delta: row.delta, currency: row.currency } : null;
  },

  async addLedger(prisma: PrismaClient, input: { resellerId: string; paymentId: string; kind: LedgerKindValue; customerYear: number; rate: string; amount: string; currency: string; state: LedgerStateValue; at: Date; clearsAt: Date; sourceKey: string }): Promise<boolean> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<{ ok: boolean }[]>`
        SELECT app_reseller_ledger_add(${input.resellerId}::uuid, ${input.paymentId}::uuid, ${input.kind}, ${input.customerYear}::integer, ${input.rate}::numeric, ${input.amount}::numeric,
                                       ${input.currency}, ${input.state}, ${input.at}::timestamptz, ${input.clearsAt}::timestamptz, ${input.sourceKey}) AS ok`,
    );
    return row?.ok === true;
  },

  /** The whole ledger of a reseller (or one payment): balances and statements are computed over every row. */
  async ledger(prisma: PrismaClient, resellerId: string, paymentId: string | null = null): Promise<LedgerRow[]> {
    const rows = await asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`
        SELECT id::text, kind, payment_id::text, customer_org_id::text, customer_name, customer_year, rate, amount, currency, state, at, clears_at, payout_id::text, charge
          FROM app_reseller_ledger(${resellerId}::uuid, ${paymentId}::uuid)`,
    );
    return rows.map((row) => ({
      id: row['id'] as string,
      kind: row['kind'] as LedgerKindValue,
      paymentId: row['payment_id'] as string,
      customerOrgId: row['customer_org_id'] as string,
      customerName: row['customer_name'] as string,
      customerYear: row['customer_year'] as number,
      rate: row['rate'] as string,
      amount: row['amount'] as string,
      currency: row['currency'] as string,
      state: row['state'] as LedgerStateValue,
      at: new Date(row['at'] as string),
      clearsAt: new Date(row['clears_at'] as string),
      payoutId: (row['payout_id'] as string | null) ?? null,
      charge: row['charge'] as string,
    }));
  },

  async clear(prisma: PrismaClient, now: Date): Promise<number> {
    const [row] = await asApp(prisma, (tx) => tx.$queryRaw<{ n: number }[]>`SELECT app_reseller_clear(${now}::timestamptz) AS n`);
    return Number(row?.n ?? 0);
  },

  async payoutBegin(prisma: PrismaClient, userId: string, resellerId: string, currency: string, amount: string, entryIds: string[]): Promise<string | null> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<{ id: string | null }[]>`SELECT app_reseller_payout_begin(${userId}::uuid, ${resellerId}::uuid, ${currency}, ${amount}::numeric, ${entryIds}::uuid[])::text AS id`,
    );
    return row?.id ?? null;
  },

  async payoutFinish(prisma: PrismaClient, input: { payoutId: string; entryIds: string[]; transferId: string | null; payoutAmount: string | null; payoutCurrency: string | null; rate: string | null; rateDate: string | null; failed: boolean }): Promise<boolean> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<{ ok: boolean }[]>`
        SELECT app_reseller_payout_finish(${input.payoutId}::uuid, ${input.entryIds}::uuid[], ${input.transferId}, ${input.payoutAmount}::numeric, ${input.payoutCurrency},
                                          ${input.rate}::numeric, ${input.rateDate}::date, ${input.failed}) AS ok`,
    );
    return row?.ok === true;
  },

  /** The latest 200 payouts (bounded in the function). */
  async payouts(prisma: PrismaClient, resellerId: string): Promise<PayoutRow[]> {
    const rows = await asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`SELECT id::text, amount, currency, payout_amount, payout_currency, fx_rate, fx_date::text, status, requested_at, settled_at FROM app_reseller_payouts(${resellerId}::uuid)`,
    );
    return rows.map((row) => ({
      id: row['id'] as string,
      amount: row['amount'] as string,
      currency: row['currency'] as string,
      payoutAmount: trimDecimal(row['payout_amount']),
      payoutCurrency: (row['payout_currency'] as string | null) ?? null,
      fxRate: trimDecimal(row['fx_rate']),
      fxDate: (row['fx_date'] as string | null) ?? null,
      status: row['status'] as PayoutRow['status'],
      requestedAt: new Date(row['requested_at'] as string),
      settledAt: date(row['settled_at']),
    }));
  },

  async customersPage(prisma: PrismaClient, resellerId: string, request: PageRequest) {
    const position = after(request);
    const rows = await asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`
        SELECT customer_org_id::text, name, source, self_dealing, tagged_at, first_collected_at, collected, total
          FROM app_reseller_customers_page(${resellerId}::uuid, ${position.at}::timestamptz, ${position.id}::uuid, ${request.limit + 1}::int)`,
    );
    return page(
      rows,
      request,
      (row) => ({
        organizationId: row['customer_org_id'] as string,
        name: row['name'] as string,
        source: row['source'] as string,
        selfDealing: row['self_dealing'] === true,
        taggedAt: new Date(row['tagged_at'] as string),
        firstCollectedAt: date(row['first_collected_at']),
        collected: (row['collected'] as { currency: string; amount: string }[]) ?? [],
      }),
      'tagged_at',
      'customer_org_id',
    );
  },

  async setConnect(prisma: PrismaClient, resellerId: string, accountId: string, ready: boolean): Promise<void> {
    await asApp(prisma, (tx) => tx.$executeRaw`SELECT app_reseller_connect_set(${resellerId}::uuid, ${accountId}, ${ready})`);
  },

  async createRegistration(prisma: PrismaClient, userId: string, resellerId: string, input: { prospectName: string; prospectDomain: string; note: string }): Promise<string | null> {
    const [row] = await asApp(prisma, (tx) =>
      tx.$queryRaw<{ id: string | null }[]>`SELECT app_reseller_registration_create(${userId}::uuid, ${resellerId}::uuid, ${input.prospectName}, ${input.prospectDomain}, ${input.note})::text AS id`,
    );
    return row?.id ?? null;
  },

  /** An operator's view (actor set) or a reseller's own (actor null, reseller set). */
  async registrationsPage(prisma: PrismaClient, scope: { actor: string | null; resellerId: string | null; status: string | null }, request: PageRequest) {
    const position = after(request);
    const run = () =>
      asApp(prisma, (tx) =>
        tx.$queryRaw<Record<string, unknown>[]>`
          SELECT id::text, reseller_id::text, reseller_name, prospect_name, prospect_domain, note, status, created_at, decided_at, expires_at, total
            FROM app_reseller_registrations_page(${scope.actor}::uuid, ${scope.resellerId}::uuid, ${scope.status}, ${position.at}::timestamptz, ${position.id}::uuid, ${request.limit + 1}::int)`,
      );
    const rows = scope.actor ? await asOperator(run) : await run();
    return page(
      rows,
      request,
      (row) => ({
        id: row['id'] as string,
        resellerId: row['reseller_id'] as string,
        resellerName: row['reseller_name'] as string,
        prospectName: row['prospect_name'] as string,
        prospectDomain: row['prospect_domain'] as string,
        note: row['note'] as string,
        status: row['status'] as 'PENDING' | 'APPROVED' | 'DENIED',
        createdAt: new Date(row['created_at'] as string),
        decidedAt: date(row['decided_at']),
        expiresAt: date(row['expires_at']),
      }),
      'created_at',
    );
  },

  async decideRegistration(prisma: PrismaClient, actor: string, id: string, approve: boolean, days: number): Promise<boolean> {
    const [row] = await asOperator(() => asApp(prisma, (tx) => tx.$queryRaw<{ ok: boolean }[]>`SELECT app_reseller_registration_decide(${actor}::uuid, ${id}::uuid, ${approve}, ${days}::integer) AS ok`));
    return row?.ok === true;
  },

  async adminPage(prisma: PrismaClient, actor: string, request: PageRequest) {
    const position = after(request);
    const rows = await asOperator(() => asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`
        SELECT id::text, name, code, code_status, tier, standing, country, language, payout_currency, connect_ready, customers, created_at, total
          FROM app_reseller_admin_page(${actor}::uuid, ${position.at}::timestamptz, ${position.id}::uuid, ${request.limit + 1}::int)`,
    ));
    return page(
      rows,
      request,
      (row) => ({
        id: row['id'] as string,
        name: row['name'] as string,
        code: row['code'] as string,
        codeStatus: row['code_status'] as 'ACTIVE' | 'REVOKED',
        tier: row['tier'] as 'STANDARD' | 'STRATEGIC',
        standing: row['standing'] as ResellerStandingValue,
        country: row['country'] as string,
        language: row['language'] as string,
        payoutCurrency: row['payout_currency'] as string,
        connectReady: row['connect_ready'] === true,
        customers: Number(row['customers']),
        createdAt: new Date(row['created_at'] as string),
      }),
      'created_at',
    );
  },

  async setStanding(prisma: PrismaClient, actor: string, resellerId: string, standing: ResellerStandingValue): Promise<boolean> {
    const [row] = await asOperator(() => asApp(prisma, (tx) => tx.$queryRaw<{ ok: boolean }[]>`SELECT app_reseller_set_standing(${actor}::uuid, ${resellerId}::uuid, ${standing}) AS ok`));
    return row?.ok === true;
  },

  async reassign(prisma: PrismaClient, actor: string, customerOrgId: string, to: string, reason: string): Promise<boolean> {
    const [row] = await asOperator(() => asApp(prisma, (tx) => tx.$queryRaw<{ ok: boolean }[]>`SELECT app_reseller_reassign(${actor}::uuid, ${customerOrgId}::uuid, ${to}::uuid, ${reason}) AS ok`));
    return row?.ok === true;
  },

  async flagsPage(prisma: PrismaClient, actor: string, request: PageRequest) {
    const position = after(request);
    const rows = await asOperator(() => asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`
        SELECT id::text, reseller_id::text, reseller_name, flag, target, detail, at, total FROM app_reseller_flags_page(${actor}::uuid, ${position.at}::timestamptz, ${position.id}::uuid, ${request.limit + 1}::int)`,
    ));
    return page(
      rows,
      request,
      (row) => ({ id: row['id'] as string, resellerId: (row['reseller_id'] as string | null) ?? null, resellerName: (row['reseller_name'] as string | null) ?? null, flag: row['flag'] as string, target: row['target'] as string, detail: row['detail'] as Record<string, unknown>, at: new Date(row['at'] as string) }),
      'at',
    );
  },

  async eventsPage(prisma: PrismaClient, resellerId: string, request: PageRequest) {
    const position = after(request);
    const rows = await asApp(prisma, (tx) =>
      tx.$queryRaw<Record<string, unknown>[]>`SELECT id::text, action, target, detail, at, total FROM app_reseller_events_page(${resellerId}::uuid, ${position.at}::timestamptz, ${position.id}::uuid, ${request.limit + 1}::int)`,
    );
    return page(rows, request, (row) => ({ id: row['id'] as string, action: row['action'] as string, target: row['target'] as string, detail: row['detail'] as Record<string, unknown>, at: new Date(row['at'] as string) }), 'at');
  },
};
