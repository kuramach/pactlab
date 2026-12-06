/**
 * The connector showcase (T-202): "Pactlab Connector Showcase", a demo organization (created_via DEMO) in
 * which every shipped connector is connected and synced through its fixture adapter on synthetic data.
 * The organization is fixture-only, enforced server-side (connections/fixture-only.ts): nothing in it can
 * switch to live or start a sign-in at a provider, and no connection here calls a real provider.
 *
 * Three pacts tell the story:
 *  - "Northwind Analytics (synthetic)": everything agrees. The same revenue is seen typed by the seller
 *    (level 1), in an uploaded Stripe export (2), in the seller's folder finished in Pactlab Rinse (3),
 *    pulled from QuickBooks (4) and triangulated against Stripe and the bank (5). Terms are agreed and a
 *    letter of intent countersigned, so the LOI seat reads the customer names the seller released.
 *  - "Northwind Analytics, cooked (synthetic)": the same headline claims, faked. Forensics on the ledger,
 *    the bank, the CRM and a second ledger whose legal name does not match, and a bank confirmation
 *    answered with a different balance: each defect a cited draft, nothing accepted.
 *  - "Riverside Apartments (synthetic)" (T-202b): a multifamily pact. The seller connects Buildium, the owner's
 *    QuickBooks books and the Plaid rent account; the AppFolio export set is imported; RentCast market rents
 *    and Google Maps photos come from their fixtures (a demo organization never reaches either provider).
 *    The backdated lease batch, occupied units with no payments and the pre-sale rent bump are cited drafts;
 *    tenants stay pseudonymised (NDA stage) until the seller releases them after a letter of intent.
 *
 * Re-runnable: pacts are matched by name and only missing ones are built; `reset` deletes them first.
 * Built by `src/ops/demo-showcase.ts` (scripts/demo-org.sh runs it after the main demo). Synthetic only.
 */
import { createClaimSchema, uploadQuerySchema } from '@pactlab/contracts';
import { BuildiumFixtureTransport, NORTHWIND_RINSED_ROOM, PM_RENT_ROLL_EVIDENCE, pullPropertyManagement, quickBooksFixtureStripeExport } from '@pactlab/connectors';
import { newId, type TenantContext } from '@pactlab/domain';
import { zipSync } from 'fflate';
import { resolvePrincipal, type PrismaClient } from '@pactlab/db';
import type { createApp } from '../app';
import { AgentEvidenceService } from '../agent-evidence/agent-evidence.service';
import { ConnectionsService } from '../connections/connections.service';
import { createConnectionSchema } from '../connections/connections.schemas';
import { DEFAULT_LOI_FIELDS } from '../close/loi-content';
import { CloseService } from '../close/close.service';
import { LoiService } from '../close/loi.service';
import { DealAccess } from '../deals/deal-access';
import { DealDeletionService } from '../deals/deletion/deal-deletion.service';
import { DocumentSourcesService } from '../documents/document-sources.service';
import type { EmailSender, OutboundEmail } from '../email-login/email-sender';
import { ImportsService } from '../imports/imports.service';
import { MarketRentsService } from '../market-rents/market-rents.service';
import { PactsService } from '../pacts/pacts.service';
import { PhasesService } from '../phases/phases.service';
import { PricingService } from '../pricing/pricing.service';
import { PropertyProfileService } from '../property-profile/property-profile.service';
import { ValuationService } from '../valuation/valuation.service';
import { CleanTeamService } from '../verified-sources/clean-team.service';
import { ThirdPartyConfirmationsService } from '../verified-sources/third-party-confirmations.service';
import { VerifiedSourcesService } from '../verified-sources/verified-sources.service';
import type { OwnerSession } from './demo-org';

type App = Awaited<ReturnType<typeof createApp>>;

/** Fixed identities, so re-runs find what is there. Plus-addresses on Kumar's inbox; no email is sent to them. */
export const SHOWCASE_ORG = {
  id: '01900000-0000-7000-8000-0000000de101',
  name: 'Pactlab Connector Showcase',
  slug: 'pactlab-showcase',
  lead: { id: '01900000-0000-7000-8000-0000000de102', email: 'kumar+showcase@pactlab.ai', name: 'Showcase Deal Lead' },
  seller: { id: '01900000-0000-7000-8000-0000000de103', email: 'kumar+showcase-seller@pactlab.ai', name: 'Showcase Seller' },
  analyst: { id: '01900000-0000-7000-8000-0000000de104', email: 'kumar+showcase-analyst@pactlab.ai', name: 'Showcase Analyst' },
  teaser: { id: '01900000-0000-7000-8000-0000000de105', email: 'kumar+showcase-teaser@pactlab.ai', name: 'Showcase Teaser Buyer' },
  cleanTeam: { id: '01900000-0000-7000-8000-0000000de106', email: 'kumar+showcase-cleanteam@pactlab.ai', name: 'Showcase Clean Team' },
  /** A buyer seat on the clean pact only, after the letter of intent: reads the customer names the seller released. */
  loi: { id: '01900000-0000-7000-8000-0000000de107', email: 'kumar+showcase-loi@pactlab.ai', name: 'Showcase LOI Buyer' },
} as const;

export const SHOWCASE_PACTS = {
  clean: { name: 'Northwind Analytics (synthetic)', ledger: 'northwind-clean', bank: 'northwind-clean', hubspot: 'wren-clean', salesforce: 'finch-clean' },
  cooked: { name: 'Northwind Analytics, cooked (synthetic)', ledger: 'northwind-cooked', bank: 'northwind-cooked', hubspot: 'wren-cooked', xero: 'kestrel-cooked' },
  riverside: { name: 'Riverside Apartments (synthetic)', buildium: 'briarwood-planted', books: 'briarwood-books', bank: 'briarwood-rent', address: '1200 Riverside Drive, Austin, TX 78704' },
} as const;

const TARGET = 'Northwind Analytics, Inc. (synthetic)';
const RIVERSIDE_TARGET = 'Briarwood Commons (synthetic)';

/** What the brief asks for that has not shipped (or has no synthetic data yet): left out, never faked. The runbook repeats this list. */
export const SHOWCASE_LEFT_OUT: readonly { readonly what: string; readonly why: string }[] = [
  { what: 'Signing (DocuSign or BoldSign)', why: 'The showcase signs its letter of intent in Pactlab; the main demo organization shows e-signature.' },
  { what: 'NetSuite in the cooked story', why: 'Xero carries the legal-name mismatch; NetSuite is shipped but not needed twice.' },
  { what: 'A recognised AppFolio export layout', why: 'T-201c has not shipped: the AppFolio export set is imported through Pactlab\'s standard multifamily templates.' },
];

/** Never delivers: keeps the message so the synthetic bank can answer its confirmation link. The showcase sends no email. */
export class CapturingEmailSender implements EmailSender {
  readonly name = 'showcase-capture';
  readonly sent: OutboundEmail[] = [];
  async send(message: OutboundEmail): Promise<void> {
    this.sent.push(message);
  }
}

/** A fresh request id per call: a verified pull is idempotent per request (its sync-run key), as each HTTP request is. */
const rid = () => `ops-demo-showcase-${newId()}`;
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'unknown error');

/** The organization and its five people, as the schema owner. Idempotent. */
export async function ensureShowcaseOrganization(owner: OwnerSession): Promise<void> {
  const other = await owner.query<{ id: string }>(`SELECT id FROM organizations WHERE slug = $1 AND id <> $2`, [SHOWCASE_ORG.slug, SHOWCASE_ORG.id]);
  if (other.rows.length > 0) throw new Error(`Another organization already uses the slug ${SHOWCASE_ORG.slug}; refusing to touch it.`);
  await owner.query(
    `INSERT INTO organizations (id, name, slug, auth_method, status, created_via, updated_at) VALUES ($1, $2, $3, 'EMAIL_CODE', 'ACTIVE', 'DEMO', now())
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, status = 'ACTIVE'`,
    [SHOWCASE_ORG.id, SHOWCASE_ORG.name, SHOWCASE_ORG.slug],
  );
  for (const person of [SHOWCASE_ORG.lead, SHOWCASE_ORG.seller, SHOWCASE_ORG.analyst, SHOWCASE_ORG.teaser, SHOWCASE_ORG.cleanTeam, SHOWCASE_ORG.loi]) {
    await owner.query(
      `INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name, email = EXCLUDED.email`,
      [person.id, `pactlab|${person.id}`, person.name, person.email],
    );
  }
  // The seller is a guest on each pact (ADR 0014), never an organization member.
  await owner.query(
    `INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'ORG_OWNER'), ($4, $2, $5, 'MEMBER'), ($6, $2, $7, 'MEMBER'), ($8, $2, $9, 'MEMBER'), ($10, $2, $11, 'MEMBER')
     ON CONFLICT DO NOTHING`,
    [newId(), SHOWCASE_ORG.id, SHOWCASE_ORG.lead.id, newId(), SHOWCASE_ORG.analyst.id, newId(), SHOWCASE_ORG.teaser.id, newId(), SHOWCASE_ORG.cleanTeam.id, newId(), SHOWCASE_ORG.loi.id],
  );
}

async function addPeople(owner: OwnerSession, dealId: string, extra: readonly (readonly [string, string])[] = []): Promise<void> {
  const seats = [
    [SHOWCASE_ORG.seller.id, 'TARGET_CONTRIBUTOR'],
    [SHOWCASE_ORG.analyst.id, 'ANALYST'],
    [SHOWCASE_ORG.teaser.id, 'VIEWER'],
    [SHOWCASE_ORG.cleanTeam.id, 'REVIEWER'],
    ...extra,
  ] as const;
  for (const [userId, role] of seats)
    await owner.query(
      `INSERT INTO deal_memberships (id, organization_id, deal_id, user_id, role) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (organization_id, deal_id, user_id) DO NOTHING`,
      [newId(), SHOWCASE_ORG.id, dealId, userId, role],
    );
}

interface Built {
  readonly dealId: string;
  readonly lines: string[];
}

/** Runs one step; a failure becomes a report line and the pact goes on. */
async function step(lines: string[], label: string, run: () => Promise<string>): Promise<void> {
  try {
    lines.push(`${label}: ${await run()}`);
  } catch (error) {
    lines.push(`${label}: FAILED (${errorText(error)})`);
  }
}

async function startPact(app: App, lead: TenantContext, name: string, seller: { readonly name: string; readonly companyType: 'SOFTWARE_SAAS' | 'MULTIFAMILY' } = { name: TARGET, companyType: 'SOFTWARE_SAAS' }): Promise<string> {
  const started = await app.get(PactsService, { strict: false }).start(
    lead,
    {
      name,
      baseCurrency: 'USD',
      initiatedBy: 'BUYER',
      buyer: { name: 'Showcase Capital (synthetic)', ownership: 'PRIVATE', ticker: null, exchange: null, website: null, companyType: null },
      seller: { name: seller.name, ownership: 'PRIVATE', ticker: null, exchange: null, website: null, companyType: seller.companyType },
      askingPrice: null,
      linkedSale: null,
      persona: null,
      packModules: [],
      lenses: null,
    },
    rid(),
  );
  return started.id;
}

async function stripeExport(app: App, buyer: TenantContext, dealId: string, company: 'northwind-clean' | 'northwind-cooked'): Promise<string> {
  const imports = app.get(ImportsService, { strict: false });
  const upload = await imports.upload(buyer, dealId, uploadQuerySchema.parse({ system: 'stripe', fileName: 'stripe-invoice-lines.csv' }), new TextEncoder().encode(quickBooksFixtureStripeExport(company)), rid());
  await imports.import(buyer, dealId, upload.id, upload.suggestedMapping as never, rid());
  return 'Stripe billing export imported (level 2)';
}

async function engineering(app: App, buyer: TenantContext, dealId: string): Promise<string> {
  const connections = app.get(ConnectionsService, { strict: false });
  const wanted = [
    { provider: 'github', displayName: 'Northwind platform repository (synthetic data: demo connection)', mode: 'FIXTURE', config: { repository: 'brightwave/platform' } },
    { provider: 'jira', displayName: 'Northwind delivery tracker (synthetic data: demo connection)', mode: 'FIXTURE', config: { site: 'brightwave.atlassian.net', projectKeys: ['BW'] } },
    { provider: 'mcp', displayName: 'Dependabot alerts through the GitHub MCP server (synthetic data: demo connection)', mode: 'FIXTURE', config: { server: 'github', target: { repository: 'troubledco/core' } } },
  ];
  for (const payload of wanted) {
    const created = (await connections.create(buyer, dealId, createConnectionSchema.parse(payload), rid())) as { id: string };
    await connections.requestSync(buyer, dealId, created.id, `showcase-${created.id}`, rid());
  }
  return 'GitHub, Jira and an MCP evidence server synced';
}

async function documents(app: App, buyer: TenantContext, dealId: string, provider: 'google-drive' | 'onedrive'): Promise<string> {
  const sources = app.get(DocumentSourcesService, { strict: false });
  const label = provider === 'google-drive' ? 'Google Drive' : 'OneDrive';
  const { id } = await sources.connect(buyer, dealId, { provider, mode: 'FIXTURE', displayName: `Northwind data room on ${label} (synthetic data: demo connection)`, folder: 'brightwave-saas' }, rid());
  await sources.sync(buyer, dealId, id, rid());
  return `${label} data room synced`;
}

/**
 * An AI tool's submission through MCP `submit_evidence` (level 2): evidence for a person to check, never a
 * finding. The service is built here, not resolved: it is mounted only with the MCP server.
 */
async function agentEvidence(submitter: AgentEvidenceService, buyer: TenantContext, dealId: string): Promise<string> {
  const result = await submitter.submit(
    buyer,
    {
      dealId,
      evidenceType: 'billing.invoice_line',
      payload: { line_id: 'showcase-agent-1', customer_id: 'cus_showcase', currency: 'USD', amount: '1200.00', interval: 'month', created: '2026-10-01' },
      citation: { url: 'https://billing.example/invoices/showcase-1', quote: 'Invoice showcase-1: 1,200.00 USD (synthetic)' },
    },
    { clientId: 'pactlab-showcase-agent' },
    rid(),
  );
  return `MCP submit_evidence example recorded (level ${result.trustLevel}, ${result.outcome.toLowerCase()})`;
}

/** The clean story: every connector agrees, and the revenue figure climbs the ladder from typed to triangulated. */
async function buildClean(app: App, owner: OwnerSession, prisma: PrismaClient, lead: TenantContext, seller: () => Promise<TenantContext | null>): Promise<Built> {
  const pact = SHOWCASE_PACTS.clean;
  const dealId = await startPact(app, lead, pact.name);
  await addPeople(owner, dealId, [[SHOWCASE_ORG.loi.id, 'VIEWER']]);
  const lines: string[] = [];
  const buyer: TenantContext = { ...lead, dealIds: [...lead.dealIds, dealId as never] };
  const contributor = await seller();
  if (!contributor) throw new Error('The showcase seller cannot be resolved.');
  const sellerOn: TenantContext = { ...contributor, dealIds: [...contributor.dealIds, dealId as never] };
  const verified = app.get(VerifiedSourcesService, { strict: false });
  let ledgerId: string | null = null;
  await step(lines, 'QuickBooks', async () => {
    ledgerId = (await verified.connect(sellerOn, dealId, { mode: 'FIXTURE', company: pact.ledger, via: 'PACT' }, rid())).id;
    return 'connected by the seller and pulled (level 4)';
  });
  await step(lines, 'Bank', async () => {
    await verified.connectBank(sellerOn, dealId, { bank: pact.bank, via: 'PACT' }, rid());
    return 'Plaid bank feed connected and pulled (level 4)';
  });
  await step(lines, 'Stripe', () => stripeExport(app, buyer, dealId, pact.ledger));
  await step(lines, 'CRM', async () => {
    await verified.connectHubSpot(sellerOn, dealId, { portal: pact.hubspot, via: 'PACT' }, rid());
    await verified.connectSalesforce(sellerOn, dealId, { org: pact.salesforce, via: 'PACT' }, rid());
    return 'HubSpot and Salesforce connected and pulled';
  });
  await step(lines, 'Engineering', () => engineering(app, buyer, dealId));
  await step(lines, 'Documents', () => documents(app, buyer, dealId, 'google-drive'));
  await step(lines, 'AI tools', () => agentEvidence(new AgentEvidenceService(prisma, new DealAccess(prisma)), buyer, dealId));
  await step(lines, 'Forensics', async () => {
    if (!ledgerId) return 'skipped (no ledger)';
    const run = await verified.runForensics(buyer, dealId, ledgerId, rid());
    const bank = await verified.runTriangulation(buyer, dealId, rid());
    const sources = (await verified.list(buyer, dealId, rid())).items;
    for (const crm of sources.filter((source) => source.provider === 'hubspot' || source.provider === 'salesforce')) await verified.runForensics(buyer, dealId, crm.id, rid());
    const view = await verified.disclosure(buyer, dealId, ledgerId, {}, rid());
    const passed = [...run.results, ...bank.results].filter((result) => result.outcome === 'PASS').length;
    return `${run.drafted + bank.drafted} drafts, ${passed} passing comparisons; revenue at level ${view.trust.level} (${view.trust.label})`;
  });
  await step(lines, 'Level 1', async () => {
    if (!ledgerId) return 'skipped (no ledger)';
    const view = await verified.disclosure(buyer, dealId, ledgerId, {}, rid());
    const year = view.revenueByYear.at(-2) ?? view.revenueByYear.at(-1);
    if (!year) return 'no revenue year to type';
    await app.get(PhasesService, { strict: false }).createClaim(
      buyer,
      dealId,
      createClaimSchema.parse({ statement: `Seller, typed in the teaser: FY${year.year} revenue was USD ${year.amount}.`, source: 'Teaser, typed by the seller (synthetic)' }),
      rid(),
    );
    return `FY${year.year} revenue typed by the seller as a claim (level 1)`;
  });
  await step(lines, 'Disclosure', async () => {
    await verified.recordNda(sellerOn, dealId, { signedOn: new Date().toISOString().slice(0, 10) }, rid());
    const team = app.get(CleanTeamService, { strict: false });
    const named = await team.name(buyer, dealId, SHOWCASE_ORG.cleanTeam.id, rid());
    const member = named.members.find((entry) => entry.userId === SHOWCASE_ORG.cleanTeam.id);
    if (member) await team.approve(sellerOn, dealId, member.id, rid());
    return 'NDA recorded (pseudonymised detail), clean-team member approved by both sides';
  });
  await step(lines, 'Rinse', () => rinsedFolder(app, buyer, sellerOn, dealId));
  await step(lines, 'Letter of intent', () => letterOfIntent(app, buyer, sellerOn, dealId));
  await step(lines, 'Released names', async () => {
    if (!ledgerId) return 'skipped (no ledger)';
    const view = await verified.disclosure(buyer, dealId, ledgerId, {}, rid());
    if (view.stage !== 'LOI') return `skipped (the pact is at the ${view.stage} stage)`;
    const keys = view.customers.slice(0, RELEASED_CUSTOMERS).map((customer) => customer.key);
    if (keys.length === 0) return 'no customers to release';
    await verified.release(sellerOn, dealId, ledgerId, { scope: 'RECORDS', audience: 'BUYER', customerKeys: keys }, rid());
    return `the seller released the ${keys.length} largest customers by name; the rest stay lettered`;
  });
  return { dealId, lines };
}

/** How many customers the seller names after the letter of intent: the largest, so the LOI seat sees names and letters side by side. */
export const RELEASED_CUSTOMERS = 3;

/**
 * Level 3 (T-202b): the seller's folder finished in Pactlab Rinse, uploaded by the seller as the Rinse zip
 * (injection path b: a seller has no fixture folder of their own to connect), then by the deal team so the
 * hand-sourced debt schedule becomes a claim. Every file is matched to its manifest entry by SHA-256.
 */
async function rinsedFolder(app: App, buyer: TenantContext, seller: TenantContext, dealId: string): Promise<string> {
  const sources = app.get(DocumentSourcesService, { strict: false });
  const entries = Object.fromEntries(NORTHWIND_RINSED_ROOM.files.map((file) => [`Northwind diligence set/${file.folder ? `${file.folder}/` : ''}${file.name}`, new TextEncoder().encode(file.text)]));
  const contentBase64 = Buffer.from(zipSync(entries)).toString('base64');
  const fileName = 'Northwind diligence set (Pactlab Rinse).zip';
  await sources.importRinsedArchive(seller, dealId, { fileName, contentBase64, shared: true }, rid());
  await sources.importRinsedArchive(buyer, dealId, { fileName, contentBase64, shared: true }, rid());
  return 'the seller uploaded the Northwind folder finished in Pactlab Rinse (level 3), every file matched to its manifest; the hand-sourced debt schedule is a claim';
}

/**
 * Terms agreed and a letter of intent countersigned in Pactlab (T-202b), so exclusivity runs and the pact
 * reaches the LOI stage: one base scenario, the value investor's pricing, terms proposed and accepted.
 */
async function letterOfIntent(app: App, buyer: TenantContext, seller: TenantContext, dealId: string): Promise<string> {
  await app.get(ValuationService, { strict: false }).create(
    buyer,
    dealId,
    {
      name: 'Base (synthetic)',
      scenarioCase: 'BASE',
      values: {
        assumptions: { method: 'ARR_MULTIPLE', arr: '12000000', multiple: '5' },
        bridge: { cash: '1500000', debt: '0', debtLikeItems: '0', workingCapitalAdjustment: '0' },
        stockConsiderationShare: '0',
        findingLinks: [],
        balanceSheetLinks: [],
        lbo: null,
        accretionDilution: null,
        sensitivity: null,
      },
    } as never,
    rid(),
  );
  const pricing = app.get(PricingService, { strict: false });
  await pricing.evaluate(buyer, dealId, { persona: 'VALUE_INVESTOR' }, rid());
  const drafted = await pricing.draftTerms(buyer, dealId, rid());
  const batch = drafted.batches[0];
  if (!batch) return 'terms could not be drafted';
  await pricing.propose(buyer, dealId, batch.id, rid());
  await pricing.respond(seller, dealId, { responses: batch.terms.map((term) => ({ ordinal: term.ordinal, decision: 'ACCEPT' as const, note: '' })) }, rid());
  const close = app.get(CloseService, { strict: false });
  await close.nameSignatory(buyer, dealId, 'BUYER', { userId: SHOWCASE_ORG.lead.id }, rid());
  await close.nameSignatory(seller, dealId, 'SELLER', { userId: SHOWCASE_ORG.seller.id }, rid());
  const loi = app.get(LoiService, { strict: false });
  const id = (await loi.draft(buyer, dealId, rid())).current?.id;
  if (!id) return 'letter of intent not drafted';
  await loi.saveFields(buyer, dealId, id, { ...DEFAULT_LOI_FIELDS, governingLaw: 'the State of Delaware (synthetic)', targetSigningDate: null }, rid());
  await loi.send(buyer, dealId, id, 'IN_APP', rid());
  await loi.sign(buyer, dealId, id, rid());
  await loi.sign(seller, dealId, id, rid());
  return 'terms agreed; letter of intent countersigned in Pactlab, exclusivity running (LOI stage)';
}

/** The cooked story: the same claims, faked; forensics catch each defect as a cited draft. */
async function buildCooked(app: App, owner: OwnerSession, lead: TenantContext, seller: () => Promise<TenantContext | null>, mail: CapturingEmailSender | null): Promise<Built> {
  const pact = SHOWCASE_PACTS.cooked;
  const dealId = await startPact(app, lead, pact.name);
  await addPeople(owner, dealId);
  const lines: string[] = [];
  const buyer: TenantContext = { ...lead, dealIds: [...lead.dealIds, dealId as never] };
  const contributor = await seller();
  if (!contributor) throw new Error('The showcase seller cannot be resolved.');
  const sellerOn: TenantContext = { ...contributor, dealIds: [...contributor.dealIds, dealId as never] };
  const verified = app.get(VerifiedSourcesService, { strict: false });
  const ids: { ledger?: string; xero?: string; hubspot?: string } = {};
  await step(lines, 'QuickBooks', async () => {
    ids.ledger = (await verified.connect(sellerOn, dealId, { mode: 'FIXTURE', company: pact.ledger, via: 'PACT' }, rid())).id;
    return 'connected by the seller and pulled (level 4)';
  });
  await step(lines, 'Bank', async () => {
    await verified.connectBank(sellerOn, dealId, { bank: pact.bank, via: 'PACT' }, rid());
    return 'Plaid bank feed connected and pulled';
  });
  await step(lines, 'Stripe', () => stripeExport(app, buyer, dealId, pact.ledger));
  await step(lines, 'CRM', async () => {
    ids.hubspot = (await verified.connectHubSpot(sellerOn, dealId, { portal: pact.hubspot, via: 'PACT' }, rid())).id;
    return 'HubSpot connected and pulled';
  });
  await step(lines, 'Second ledger', async () => {
    ids.xero = (await verified.connectXero(sellerOn, dealId, { organisation: pact.xero, via: 'PACT' }, rid())).id;
    return 'Xero entity connected and pulled';
  });
  await step(lines, 'Documents', () => documents(app, buyer, dealId, 'onedrive'));
  await step(lines, 'Forensics', async () => {
    const flagged: string[] = [];
    let drafted = 0;
    for (const id of [ids.ledger, ids.xero, ids.hubspot]) {
      if (!id) continue;
      const run = await verified.runForensics(buyer, dealId, id, rid());
      drafted += run.drafted;
      flagged.push(...run.results.filter((result) => result.outcome === 'FLAG').map((result) => result.check));
    }
    const bank = await verified.runTriangulation(buyer, dealId, rid());
    drafted += bank.drafted;
    flagged.push(...bank.results.filter((result) => result.outcome === 'FLAG').map(() => 'BANK_TRIANGULATION'));
    return `${drafted} cited drafts (${[...new Set(flagged)].join(', ')})`;
  });
  await step(lines, 'Confirmation', () => bankConfirmation(app, buyer, sellerOn, dealId, mail));
  return { dealId, lines };
}

/**
 * Riverside Apartments (T-202b): a multifamily pact on the property-management connectors (T-201). The seller
 * connects Buildium (a planted synthetic account), the owner's QuickBooks books and the rent account through
 * Plaid; the deal team imports the AppFolio export set (rent roll, T-12, delinquency) through Pactlab's standard
 * templates, retrieves RentCast market rents and the Google Maps photos (fixtures: a demo organization never
 * reaches either), and runs the property checks. Tenants stay pseudonymised at the NDA stage.
 */
async function buildRiverside(app: App, owner: OwnerSession, lead: TenantContext, seller: () => Promise<TenantContext | null>): Promise<Built> {
  const pact = SHOWCASE_PACTS.riverside;
  const dealId = await startPact(app, lead, pact.name, { name: RIVERSIDE_TARGET, companyType: 'MULTIFAMILY' });
  await addPeople(owner, dealId);
  const lines: string[] = [];
  const buyer: TenantContext = { ...lead, dealIds: [...lead.dealIds, dealId as never] };
  const contributor = await seller();
  if (!contributor) throw new Error('The showcase seller cannot be resolved.');
  const sellerOn: TenantContext = { ...contributor, dealIds: [...contributor.dealIds, dealId as never] };
  const verified = app.get(VerifiedSourcesService, { strict: false });
  let buildiumId: string | null = null;
  await step(lines, 'Buildium', async () => {
    buildiumId = (await verified.connectPropertyManagement(sellerOn, dealId, { mode: 'FIXTURE', account: pact.buildium, via: 'PACT' }, rid())).id;
    return 'connected by the seller and pulled: rent roll, leases, tenant ledgers, deposits and books (level 4)';
  });
  await step(lines, 'Books', async () => {
    await verified.connect(sellerOn, dealId, { mode: 'FIXTURE', company: pact.books, via: 'PACT' }, rid());
    return "the owner's QuickBooks books connected by the seller (level 4)";
  });
  await step(lines, 'Bank', async () => {
    await verified.connectBank(sellerOn, dealId, { bank: pact.bank, via: 'PACT' }, rid());
    return 'the rent account connected through Plaid (level 4)';
  });
  await step(lines, 'AppFolio exports', () => appFolioExports(app, buyer, dealId, pact.buildium));
  await step(lines, 'Market rents', async () => {
    const rents = app.get(MarketRentsService, { strict: false });
    await rents.setAddress(buyer, dealId, pact.address, rid());
    const retrieved = await rents.retrieve(buyer, dealId, rid());
    return `RentCast (fixture) estimates for ${retrieved.floorPlans.length} floor plans (${retrieved.source ?? 'no source'})`;
  });
  await step(lines, 'Property profile', async () => {
    const profile = app.get(PropertyProfileService, { strict: false });
    await profile.populate(buyer, dealId, null, rid());
    const view = await profile.refreshPhotos(buyer, dealId, rid());
    return `public record proposed (RentCast fixture) and ${view.photos.items.length} Google Maps photos (fixture)`;
  });
  await step(lines, 'Forensics', async () => {
    if (!buildiumId) return 'skipped (no Buildium source)';
    const run = await verified.runForensics(buyer, dealId, buildiumId, rid());
    const flagged = run.results.filter((result) => result.outcome === 'FLAG').map((result) => result.check);
    return `${run.drafted} cited drafts (${[...new Set(flagged)].join(', ')})`;
  });
  await step(lines, 'Disclosure', async () => {
    await verified.recordNda(sellerOn, dealId, { signedOn: new Date().toISOString().slice(0, 10) }, rid());
    return 'NDA recorded: units and tenants pseudonymised ("Unit A-12, Tenant 47"); names wait for the seller\'s release after a letter of intent';
  });
  return { dealId, lines };
}

/** Decimal strings in cents, summed exactly. */
const toCents = (value: string | null | undefined) => Math.round(Number(value ?? '0') * 100);
const fromCents = (cents: number) => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;
const csv = (header: readonly string[], rows: readonly (readonly (string | null | undefined)[])[]) =>
  [header.join(','), ...rows.map((row) => row.map((cell) => (cell ?? '').replace(/,/g, ' ')).join(','))].join('\n');

/**
 * The AppFolio export set (T-202b): the rent roll, T-12 and delinquency a property manager exports, here
 * the same synthetic property's figures, saved in Pactlab's standard multifamily templates (a recognised
 * AppFolio layout waits on T-201c) and imported through the ordinary pipeline (level 2). No tenant names.
 */
async function appFolioExports(app: App, buyer: TenantContext, dealId: string, account: 'briarwood-planted'): Promise<string> {
  const pull = await pullPropertyManagement(new BuildiumFixtureTransport(account));
  const of = (type: string) => pull.records.filter((record) => record.evidenceType === type).map((record) => record.canonical as Record<string, string | null>);
  const roll = of(PM_RENT_ROLL_EVIDENCE);
  const rollFields = ['unit', 'building', 'type', 'sqft', 'status', 'lease_start', 'lease_end', 'in_place_rent', 'market_rent', 'balance_due'];
  const byMonth = new Map<string, number[]>();
  for (const row of of('multifamily.t12_month')) {
    const month = row['month'];
    if (!month) continue;
    const sum = byMonth.get(month) ?? [0, 0, 0, 0];
    ['rental_income', 'other_income', 'operating_expenses', 'net_operating_income'].forEach((field, i) => (sum[i] = (sum[i] ?? 0) + toCents(row[field])));
    byMonth.set(month, sum);
  }
  const t12 = [...byMonth].sort(([a], [b]) => a.localeCompare(b)).slice(-12);
  const delinquency = of('multifamily.delinquency');
  const files: { target: string; fileName: string; body: string }[] = [
    { target: 'MULTIFAMILY_RENT_ROLL', fileName: 'appfolio-rent-roll.csv', body: csv(rollFields, roll.map((row) => rollFields.map((field) => row[field]))) },
    { target: 'MULTIFAMILY_T12', fileName: 'appfolio-twelve-month-statement.csv', body: csv(['month', 'rental_income', 'other_income', 'operating_expenses', 'net_operating_income'], t12.map(([month, sums]) => [month, ...sums.map(fromCents)])) },
    { target: 'MULTIFAMILY_DELINQUENCY', fileName: 'appfolio-delinquency.csv', body: csv(['unit', 'building', 'balance_due', 'days_past_due'], delinquency.map((row) => [row['unit'], row['building'], row['balance_due'], row['days_past_due']])) },
  ];
  const imports = app.get(ImportsService, { strict: false });
  for (const file of files) {
    const upload = await imports.upload(buyer, dealId, uploadQuerySchema.parse({ system: 'pactlab_standard', fileName: file.fileName, target: file.target }), new TextEncoder().encode(file.body), rid());
    await imports.import(buyer, dealId, upload.id, upload.suggestedMapping as never, rid());
  }
  return `rent roll (${roll.length} units), twelve-month statement and delinquency (${delinquency.length} units) imported (level 2)`;
}

/**
 * A confirmation request (T-200h) the "bank" answers with a different balance. The request goes to a
 * synthetic `.example` address through the capturing sender: nothing is delivered, and the synthetic bank
 * answers on Pactlab's own form with the link it would have received.
 */
async function bankConfirmation(app: App, buyer: TenantContext, seller: TenantContext, dealId: string, mail: CapturingEmailSender | null): Promise<string> {
  if (!mail) return 'skipped (no capturing sender in this run)';
  const confirmations = app.get(ThirdPartyConfirmationsService, { strict: false });
  const asOf = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 0)).toISOString().slice(0, 10);
  const proposed = await confirmations.propose(
    buyer,
    dealId,
    { kind: 'BANK_BALANCE', asOf, counterpartyName: 'First Synthetic Bank (synthetic)', counterpartyEmail: 'confirmations@bank.example', contactSource: "The bank's published audit-confirmations address (synthetic)", currency: 'USD', statedAmount: '1850000.00' },
    rid(),
  );
  await confirmations.consent(seller, dealId, proposed.id, { decision: 'CONSENT' }, rid());
  const before = mail.sent.length;
  await confirmations.send(buyer, dealId, proposed.id, rid());
  const link = mail.sent.slice(before).map((message) => /\/confirm\/([A-Za-z0-9_-]{20,})/.exec(message.text)?.[1]).find(Boolean);
  if (!link) return 'sent, but no confirmation link was captured';
  await confirmations.answer(link, { answer: 'DISAGREED', amount: '1240000.00', note: 'Balance per our records at that date (synthetic).' });
  await confirmations.list(buyer, dealId, { limit: 50 }, rid());
  return 'bank balance confirmation answered with a different balance (USD 1,240,000.00 against 1,850,000.00 stated)';
}

/** Creates the organization, then whatever showcase pacts are missing (all of them after `reset`). Returns the report lines. */
export async function runShowcase(app: App, owner: OwnerSession, prisma: PrismaClient, options: { reset: boolean; mail: CapturingEmailSender | null }): Promise<string[]> {
  const report: string[] = [];
  await ensureShowcaseOrganization(owner);
  const principal = (id: string) => resolvePrincipal(prisma, { subject: `pactlab|${id}`, externalOrganizationId: SHOWCASE_ORG.id, issuer: 'PACTLAB' });
  const existing = await owner.query<{ id: string; name: string }>(`SELECT id, name FROM deals WHERE organization_id = $1 AND status <> 'DELETED'`, [SHOWCASE_ORG.id]);
  const lead = await principal(SHOWCASE_ORG.lead.id);
  if (!lead) throw new Error('The showcase deal lead cannot be resolved.');
  if (options.reset && existing.rows.length > 0) {
    const deletion = app.get(DealDeletionService, { strict: false });
    for (const deal of existing.rows) await deletion.delete({ ...lead, dealIds: [...lead.dealIds, deal.id as never] }, deal.id, deal.name, rid());
    report.push(`reset: ${existing.rows.length} showcase pacts deleted`);
  }
  const have = new Set(options.reset ? [] : existing.rows.map((row) => row.name));
  const seller = () => principal(SHOWCASE_ORG.seller.id);
  for (const [key, build] of [
    ['clean', () => buildClean(app, owner, prisma, lead, seller)],
    ['cooked', () => buildCooked(app, owner, lead, seller, options.mail)],
    ['riverside', () => buildRiverside(app, owner, lead, seller)],
  ] as const) {
    const name = SHOWCASE_PACTS[key].name;
    if (have.has(name)) {
      report.push(`${name}: already present`);
      continue;
    }
    try {
      const built = await build();
      report.push(`${name}:`, ...built.lines.map((line) => `  ${line}`));
    } catch (error) {
      report.push(`${name}: FAILED (${errorText(error)})`);
    }
  }
  for (const left of SHOWCASE_LEFT_OUT) report.push(`left out: ${left.what}. ${left.why}`);
  return report;
}

/** The run: the shared demo runtime with a capturing sender (no email is ever delivered), then the showcase. */
async function main(): Promise<void> {
  const { openDemoRuntime } = await import('./demo-org');
  const reset = process.argv.includes('--reset');
  const mail = new CapturingEmailSender();
  const runtime = await openDemoRuntime({ emailSender: mail });
  let report: string[];
  try {
    report = await runShowcase(runtime.app, runtime.owner, runtime.prisma, { reset, mail });
  } finally {
    await runtime.close();
  }
  process.stdout.write(
    `Connector showcase "${SHOWCASE_ORG.name}" (${runtime.environment}): sign in as ${SHOWCASE_ORG.lead.email} (deal lead), ${SHOWCASE_ORG.seller.email} (seller), ${SHOWCASE_ORG.analyst.email} (analyst), ${SHOWCASE_ORG.teaser.email} (teaser-stage buyer), ${SHOWCASE_ORG.cleanTeam.email} (clean team) or ${SHOWCASE_ORG.loi.email} (buyer after the LOI).\n${report.map((line) => ` - ${line}`).join('\n')}\n`,
  );
  if (report.some((line) => line.includes('FAILED'))) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  await main();
}
