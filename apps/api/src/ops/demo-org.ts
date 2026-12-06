/**
 * `scripts/ops-task.sh <env> src/ops/demo-org.ts [--reset]`: the demo organization (batch 2,
 * ADR 0019 amendment). Creates "Pactlab Demo (synthetic)" with
 *   - kumar+demo@pactlab.ai: organization owner and deal lead (the buyer),
 *   - kumar+demoseller@pactlab.ai: the seller's contributor on each pact (a guest),
 *   - a synthetic reviewer, so findings are accepted by a second person,
 * and one complete pact per pack (released packs on live; every pack elsewhere), built
 * through the real services from the public pactlab-demo-data repository at a pinned commit:
 * the data room, accepted findings, Downside / Base / Upside scenarios, a persona evaluation,
 * terms countered and agreed, both sides signed off, and a closing checklist with the funds
 * confirmed — plus screening, the team, synthetic code and delivery sources, the balance sheet,
 * regulatory terms, claims, Sextant's ask, anchors and judgement (demo-enrich.ts), a second,
 * closed pact per pack for Post-Close, one seller-led Multifamily pact with a published
 * teaser and three synthetic bidders, and (with the software pack) the cooked-books and
 * clean-books verified-source pacts (demo-verified.ts). Reports at the end.
 *
 * Synthetic only, and only ever this one organization. Model calls are scripted (no Bedrock).
 * Re-running adds only what is missing; `--reset` deletes the demo organization's pacts first.
 * Sends no email. Never prints credentials.
 */
import 'reflect-metadata';
import { S3Client } from '@aws-sdk/client-s3';
import { defaultPromptRegistry, ScriptedModelTransport, TransportClaudeGateway } from '@pactlab/ai';
import { apiEnvSchema, applyDatabaseUrls, loadConfig } from '@pactlab/config';
import { FixturePropertyProvider, hasKafkaSnapshot, kafkaSnapshot } from '@pactlab/connectors';
import { createPrismaClient, resolvePrincipal, S3ObjectStore } from '@pactlab/db';
import { uploadQuerySchema } from '@pactlab/contracts';
import { COMPANY_TYPES, DEMO_DATA_COMMIT, demoDataUrl, IMPORT_TARGET_DEFINITIONS, isReleasedCompanyType, newId, packFor, type CompanyType, type TenantContext } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import pg from 'pg';
import type { PrismaClient } from '@pactlab/db';
import { D } from '@pactlab/calculations';
import { createApp } from '../app';
import { DisabledIdentityVerifier } from '../auth/identity';
import { CloseService } from '../close/close.service';
import { CriticalsService } from '../criticals/criticals.service';
import { DEFAULT_LOI_FIELDS } from '../close/loi-content';
import { demoBuildVersion } from './demo-coverage';
import type { EmailSender } from '../email-login/email-sender';
import { buildVerifiedSourcePact, VERIFIED_DEMO_PACTS } from './demo-verified';
import { LoiService } from '../close/loi.service';
import { PropertyProfileService } from '../property-profile/property-profile.service';
import { IcService } from '../ic/ic.service';
import { ConfirmationService } from '../confirmation/confirmation.service';
import { SellerService } from '../seller/seller.service';
import { createScenarioSchema } from '../valuation/valuation.schemas';
import { DealDeletionService } from '../deals/deletion/deal-deletion.service';
import { demoModelResponse } from '../demo-seed/seed';
import { SyndicationService } from '../syndication/syndication.service';
import { MusicService } from '../music/music.service';
import { EnergyService } from '../energy/energy.service';
import { SpvService } from '../spv/spv.service';
import { DocumentsService } from '../documents/documents.service';
import { FileSystemObjectStore } from '../documents/storage-adapters';
import { SignatureMalwareScanner } from '../documents/upload-policy';
import { FindingsService } from '../findings/findings.service';
import { ImportsService } from '../imports/imports.service';
import { MetricsService } from '../metrics/metrics.service';
import { ListingsService } from '../listings/listings.service';
import { PactsService } from '../pacts/pacts.service';
import { FinancingService } from '../financing/financing.service';
import { PricingService } from '../pricing/pricing.service';
import { ValuationService } from '../valuation/valuation.service';
import { bidProcess, claims, closeAndPostClose, connectKafkaSources, connectSources, demoAskingPrice, enteredComparables, finances, raise, regulatory, reports, screen, sextant, team } from './demo-enrich';

/** Fixed identities, so re-runs find what is there. */
export const DEMO_ORG = {
  id: '01900000-0000-7000-8000-0000000de001',
  name: 'Pactlab Demo (synthetic)',
  slug: 'pactlab-demo',
  buyer: { id: '01900000-0000-7000-8000-0000000de002', email: 'kumar+demo@pactlab.ai', name: 'Demo Buyer Lead' },
  seller: { id: '01900000-0000-7000-8000-0000000de003', email: 'kumar+demoseller@pactlab.ai', name: 'Demo Seller' },
  reviewer: { id: '01900000-0000-7000-8000-0000000de004', name: 'Demo Reviewer (synthetic)' },
  analyst: { id: '01900000-0000-7000-8000-0000000de005', name: 'Demo Analyst (synthetic)' },
  /** The teaser's bidders: guests on the seller-led pact only, each a firm of its own. */
  bidders: [
    { id: '01900000-0000-7000-8000-0000000de011', email: 'kumar+bidder-a@pactlab.ai', name: 'Bidder A (synthetic)', firm: 'Atlas Residential Partners (synthetic)' },
    { id: '01900000-0000-7000-8000-0000000de012', email: 'kumar+bidder-b@pactlab.ai', name: 'Bidder B (synthetic)', firm: 'Northline Capital (synthetic)' },
    { id: '01900000-0000-7000-8000-0000000de013', email: 'kumar+bidder-c@pactlab.ai', name: 'Bidder C (synthetic)', firm: 'Harbor Living Fund (synthetic)' },
  ],
} as const;

/** Who a demo organization is: its ids and people. `DEMO_ORG` is Kumar's own; the shared pool (T-113) has five more. */
export interface DemoOrgSpec {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly buyer: { readonly id: string; readonly email: string | null; readonly name: string };
  readonly seller: { readonly id: string; readonly email: string | null; readonly name: string };
  readonly reviewer: { readonly id: string; readonly name: string };
  readonly analyst: { readonly id: string; readonly name: string };
  readonly bidders: readonly { readonly id: string; readonly email: string | null; readonly name: string; readonly firm: string }[];
}

/** The demo data at a pinned commit (https://github.com/kuramach/pactlab-demo-data). */
export { DEMO_DATA_COMMIT } from '@pactlab/domain';
const REQUEST_ID = 'ops-demo-org';
const LABELS: Readonly<Record<string, string>> = {
  SOFTWARE_SAAS: 'Software & SaaS',
  FINTECH: 'Fintech',
  HEALTHCARE: 'Healthcare',
  TELECOM_MEDIA: 'Telecom & Media',
  ECOMMERCE_DTC: 'E-commerce',
  MULTIFAMILY: 'Multifamily',
  COMMERCIAL_PROPERTY: 'Commercial property',
  HOTELS: 'Hotels',
  SMALL_CLINICS: 'Clinics',
  HOSPITALS: 'Hospitals',
  PROFESSIONAL_SERVICES: 'Professional services',
  PHARMA_BIOTECH: 'Pharma & Biotech',
  VENTURE_RAISE: 'Venture raise',
  MULTIFAMILY_SYNDICATION: 'Multifamily syndication',
  MUSIC_RIGHTS: 'Music rights',
  ENERGY_GENERATION: 'Energy generation & rights',
  STARTUP_SPV: 'Startup equity SPV',
  LAW_FIRM: 'Law firm',
};
export const pactName = (type: CompanyType, closed = false) => `${LABELS[type] ?? type} demo${closed ? ', closed' : ''} (synthetic)`;
/** A raise or an SPV has no buyer terms or close, so it gets one pact; every other pack gets a second, closed one for Post-Close. */
const ROUND_PACTS: readonly CompanyType[] = ['VENTURE_RAISE', 'STARTUP_SPV'];
export const pactVariants = (type: CompanyType): readonly boolean[] => (ROUND_PACTS.includes(type) ? [false] : [false, true]);
const SELLER_LED = 'Multifamily for sale demo (synthetic)';
/** T-127: engineering diligence on a real open-source codebase. Not synthetic, not live: recorded once. */
export const KAFKA_PACT = 'Apache Kafka engineering demo (real public data)';

/** Scenario assumptions by valuation method: property by NOI and cap rate, a raise by pre-money, a catalog by royalty multiple, the rest by revenue multiple. */
function scenarios(type: CompanyType, pricedFindingIds: readonly string[]) {
  const bridge = { cash: '1500000', debt: '4000000', debtLikeItems: '250000', workingCapitalAdjustment: '0' };
  const property = type === 'MULTIFAMILY' || type === 'MULTIFAMILY_SYNDICATION' || type === 'COMMERCIAL_PROPERTY' || type === 'HOTELS';
  return (['DOWNSIDE', 'BASE', 'UPSIDE'] as const).map((scenarioCase, index) => ({
    name: `${scenarioCase[0]}${scenarioCase.slice(1).toLowerCase()} (synthetic)`,
    scenarioCase,
    values: {
      assumptions: property
        ? { method: 'NOI_CAP_RATE' as const, noi: '3200000', capRate: ['0.0675', '0.06', '0.055'][index] as string }
        : type === 'VENTURE_RAISE'
          ? { method: 'ROUND_PRE_MONEY' as const, preMoney: ['20000000', '25000000', '30000000'][index] as string }
          : type === 'STARTUP_SPV'
            ? // The round the vehicle buys into, around its stated pre-money.
              { method: 'ROUND_PRE_MONEY' as const, preMoney: ['7000000', '8000000', '9000000'][index] as string }
          : type === 'MUSIC_RIGHTS'
            ? // A royalty multiple on the catalog's decay-adjusted income (shown on the Catalog tab).
              { method: 'ARR_MULTIPLE' as const, arr: '630000', multiple: ['12', '14', '16'][index] as string }
            : type === 'ENERGY_GENERATION'
              ? // Capacity value: the plant's 600 MW as kW × a price per kW (shown on the Assets tab).
                { method: 'ARR_MULTIPLE' as const, arr: '600000', multiple: ['150', '200', '250'][index] as string }
              : { method: 'ARR_MULTIPLE' as const, arr: '12000000', multiple: ['4', '5', '6'][index] as string },
      bridge: ROUND_PACTS.includes(type) ? { cash: '0', debt: '0', debtLikeItems: '0', workingCapitalAdjustment: '0' } : bridge,
      stockConsiderationShare: '0',
      // Accepted priced risks move each case: the downside takes their high price, the upside their low.
      findingLinks: pricedFindingIds.map((findingId) => ({ findingId, point: (['HIGH', 'MID', 'LOW'] as const)[index] as 'LOW' | 'MID' | 'HIGH' })),
      balanceSheetLinks: [] as string[],
      lbo: null,
      accretionDilution: null,
      sensitivity: null,
    },
  }));
}

/**
 * A syndication's offering (T-106): the terms the README gives, the PPM, agreement and deck read by
 * the scripted `offering.extract`, every proposal confirmed by the sponsor, then the offering checks.
 */
async function syndication(app: App, buyer: TenantContext, dealId: string, data: DemoDataSource, uploaded: Readonly<Record<string, string>>): Promise<string> {
  const service = app.get(SyndicationService, { strict: false });
  const readme = (await data.file('MULTIFAMILY_SYNDICATION', 'README.md')).toString('utf8');
  const [, price, loan, equity] = /purchase price `(\d+)`, loan `(\d+)` at `5`%, equity raised `(\d+)`/.exec(readme) ?? [];
  if (!price || !loan || !equity) throw new Error('offering terms not in the README');
  await service.saveOffering(
    buyer,
    dealId,
    { currency: 'USD', purchasePrice: price, loanAmount: loan, interestRatePct: '5', equityRaise: equity, holdYears: 5, sellingCostsPct: '2', noiYear1: null, downsideNoiGrowthPct: '1', baseNoiGrowthPct: '3', upsideNoiGrowthPct: '4.5', downsideExitCapPct: '6.5', baseExitCapPct: '6', upsideExitCapPct: '5.5', exemption: 'RULE_506C' },
    REQUEST_ID,
  );
  const sources = { PPM: '02-private-placement-memorandum.pdf', OPERATING_AGREEMENT: '03-operating-agreement.pdf', DECK: '04-investor-deck.pdf' } as const;
  for (const [source, file] of Object.entries(sources)) {
    const documentId = uploaded[file];
    if (documentId) await service.extract(buyer, dealId, { documentId, source: source as keyof typeof sources }, REQUEST_ID);
  }
  const view = await service.view(buyer, dealId, REQUEST_ID);
  for (const item of view.items.filter((entry) => entry.status === 'PROPOSED')) await service.decide(buyer, dealId, item.id, { decision: 'CONFIRM' }, REQUEST_ID);
  const checks = await service.runChecks(buyer, dealId, REQUEST_ID);
  return `syndication: ${view.items.length} offering items confirmed, ${checks.created} offering drafts`;
}

/**
 * A music catalog's register (T-140): the split sheet and the administrator's ledger read by the
 * scripted `music.extract`, every proposal confirmed by the buyer, then the catalog checks.
 */
async function catalog(app: App, buyer: TenantContext, dealId: string, uploaded: Readonly<Record<string, string>>): Promise<string> {
  const service = app.get(MusicService, { strict: false });
  for (const file of ['02-split-sheet-w0077.pdf', '04-administration-ledger.pdf', '05-lien-search.pdf']) {
    const documentId = uploaded[file];
    if (documentId) await service.extract(buyer, dealId, { documentId }, REQUEST_ID);
  }
  const proposed = await service.items(buyer, dealId, { status: 'PROPOSED', limit: 100 }, REQUEST_ID);
  for (const item of proposed.items) await service.decide(buyer, dealId, item.id, { decision: 'CONFIRM' }, REQUEST_ID);
  const checks = await service.runChecks(buyer, dealId, REQUEST_ID);
  return `catalog: ${proposed.items.length} register entries confirmed, ${checks.created} catalog drafts`;
}

/**
 * An energy package's register (T-142): the reserve report and the environmental reports read by the
 * scripted `energy.extract`, every proposal confirmed by the buyer, then the energy checks.
 */
async function energy(app: App, buyer: TenantContext, dealId: string, uploaded: Readonly<Record<string, string>>): Promise<string> {
  const service = app.get(EnergyService, { strict: false });
  for (const file of ['05-reserve-report.pdf', '06-ash-pond-closure-plan.pdf', '07-decommissioning-study.pdf']) {
    const documentId = uploaded[file];
    if (documentId) await service.extract(buyer, dealId, { documentId }, REQUEST_ID);
  }
  const proposed = await service.items(buyer, dealId, { status: 'PROPOSED', limit: 100 }, REQUEST_ID);
  for (const item of proposed.items) await service.decide(buyer, dealId, item.id, { decision: 'CONFIRM' }, REQUEST_ID);
  const checks = await service.runChecks(buyer, dealId, REQUEST_ID);
  return `energy: ${proposed.items.length} register entries confirmed, ${checks.created} energy drafts`;
}

/**
 * A startup equity SPV (T-141): the vehicle and its exit paths, five investor seats (one only
 * self-certified in a 506(c) vehicle, the planted accreditation gap), the SPV checks, and version 1
 * of the published investor view. The seats are the demo data's, by pseudonymous reference.
 */
const SPV_SEATS = [
  ['INV-01', 'Marlowe Family Office (synthetic)', '600000', 'THIRD_PARTY_VERIFIED'],
  ['INV-02', 'Pinecrest Angels LLC (synthetic)', '500000', 'THIRD_PARTY_VERIFIED'],
  ['INV-03', 'Quayle Partners (synthetic)', '450000', 'THIRD_PARTY_VERIFIED'],
  ['INV-04', 'Rowan Okafor (synthetic)', '250000', 'SELF_CERTIFIED'],
  ['INV-05', 'Sable Point Capital (synthetic)', '150000', 'THIRD_PARTY_VERIFIED'],
] as const;
/**
 * Deal Criticals (T-179) on the Multifamily demo: three org standards written in words, their structure
 * proposed (scripted, no model) and confirmed, then the pact rated. The occupancy floor fails on the planted
 * trend (Bad, with the per-year figures); the expense ratio clears it (Good); the cap rate floor reads the
 * recomputed NOI against the banker's ask. Standards are the organization's, so they are written once.
 */
const DEMO_CRITICALS = [
  'Cap rate must be at least 5%',
  'Occupancy at or above 90% in each of the last 3 years',
  'Expense ratio at most 55% in each of the last 3 years',
] as const;
async function demoCriticals(app: App, buyer: TenantContext, dealId: string): Promise<string> {
  const criticals = app.get(CriticalsService, { strict: false });
  const library = await criticals.library(buyer, { companyType: 'MULTIFAMILY', limit: 100 }, REQUEST_ID);
  for (const words of DEMO_CRITICALS) {
    if (library.items.some((item) => item.words === words && item.evaluates)) continue;
    const proposed = library.items.find((item) => item.words === words) ?? (await criticals.createStandard(buyer, { companyType: 'MULTIFAMILY', words }, REQUEST_ID));
    if (!proposed.structure) throw new Error(`No structure proposed for "${words}"`);
    await criticals.confirmStandard(buyer, proposed.key, { version: proposed.version, structure: proposed.structure }, REQUEST_ID);
  }
  const run = await criticals.evaluate(buyer, dealId, REQUEST_ID);
  return `criticals (${run.rated} rated, ${run.panel.summary.policyBreaches} policy breaches)`;
}

/**
 * The multifamily demo property's profile (T-188), from the recorded synthetic fixtures of both providers: a Texas
 * address (so the sale price reads "not published"), the record reviewed and accepted as a person would, and the
 * photo gallery. The fixtures answer even in a deployed demo org: the demo never spends live provider calls.
 */
async function demoPropertyProfile(app: App, buyer: TenantContext, dealId: string): Promise<string> {
  const service = app.get(PropertyProfileService, { strict: false });
  const proposed = await service.populate(buyer, dealId, '500 Example Ave, Austin, TX 78701', REQUEST_ID);
  const kept = proposed.proposed.filter((field) => field.status === 'PRESENT').map((field) => ({ key: field.key as never, value: field.value }));
  await service.accept(buyer, dealId, { values: kept }, REQUEST_ID);
  const photos = await service.refreshPhotos(buyer, dealId, REQUEST_ID);
  return `property profile (${kept.length} values accepted, ${photos.photos.items.length} photos)`;
}

async function spvVehicle(app: App, buyer: TenantContext, dealId: string): Promise<string> {
  const service = app.get(SpvService, { strict: false });
  await service.saveVehicle(buyer, dealId, { vehicleName: 'Halyard Lumen Seed SPV LLC (synthetic)', downsideMultiple: '0.5', baseMultiple: '3', upsideMultiple: '10' }, REQUEST_ID);
  for (const [reference, label, commitment, accreditationStatus] of SPV_SEATS) await service.addSeat(buyer, dealId, { reference, label, commitment, accreditationStatus }, REQUEST_ID);
  const checks = await service.runChecks(buyer, dealId, REQUEST_ID);
  const published = await service.publish(buyer, dealId, REQUEST_ID);
  return `spv: ${SPV_SEATS.length} seats, ${checks.created} SPV drafts, investor view v${published.version} published`;
}

/**
 * A pack's P&L by year (fintech T-159, healthcare T-160, small clinics T-161, pharma T-163, e-commerce T-164, professional services T-167, telecom T-168, hospitals T-162, commercial property T-165, hotels T-166; multifamily and syndication five years, T-183): the statement imported through the
 * P&L target, its line kinds confirmed as a person would (revenue lines as revenue, "cost of" lines as
 * cost of revenue, the rest operating costs), so the multi-year trend checks read every year.
 */
export const FINTECH_PNL_FILE = 'pnl.csv';
/** The packs whose demo data carries a P&L by year. */
export const PNL_BY_YEAR_PACKS: readonly CompanyType[] = ['SOFTWARE_SAAS', 'FINTECH', 'HEALTHCARE', 'SMALL_CLINICS', 'PHARMA_BIOTECH', 'ECOMMERCE_DTC', 'PROFESSIONAL_SERVICES', 'TELECOM_MEDIA', 'HOSPITALS', 'COMMERCIAL_PROPERTY', 'HOTELS', 'MULTIFAMILY', 'MULTIFAMILY_SYNDICATION', 'VENTURE_RAISE'];
/**
 * The year each demo business started, where its history is shorter than five years (T-185): Loopwise, the venture
 * raise, began trading in January 2024, so its two years read "2 of 2 years since the business started".
 */
export const HISTORY_START_YEARS: Partial<Record<CompanyType, number>> = { VENTURE_RAISE: 2024 };
export const pnlLineKind = (account: string) => (/revenue/i.test(account) ? 'REVENUE' : /^cost of/i.test(account) ? 'COGS' : 'OPEX');
async function packPnl(app: App, buyer: TenantContext, dealId: string, data: DemoDataSource, type: CompanyType): Promise<string> {
  const imports = app.get(ImportsService, { strict: false });
  const csv = await data.file(type, FINTECH_PNL_FILE);
  const accounts = csv.toString('utf8').split(/\r?\n/).slice(1).map((row) => row.split(',')[0]?.trim() ?? '').filter(Boolean);
  const query = uploadQuerySchema.parse({ system: 'pactlab_standard', fileName: FINTECH_PNL_FILE, target: 'FINANCIAL_PNL' });
  const upload = await imports.upload(buyer, dealId, query, new Uint8Array(csv), REQUEST_ID);
  const mapping = { ...(upload.suggestedMapping as object), lineKinds: Object.fromEntries(accounts.map((account) => [account, pnlLineKind(account)])) };
  await imports.import(buyer, dealId, upload.id, mapping as never, REQUEST_ID);
  return `pnl: ${accounts.length} lines by year`;
}

/** The schema owner's session: a pg client when deployed, PGlite in tests. */
export interface OwnerSession {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

/** The organization, its three people and their memberships, as the schema owner. Idempotent. */
export async function ensureDemoOrganization(owner: OwnerSession, spec: DemoOrgSpec = DEMO_ORG): Promise<void> {
  const other = await owner.query<{ id: string }>(`SELECT id FROM organizations WHERE slug = $1 AND id <> $2`, [spec.slug, spec.id]);
  if (other.rows.length > 0) throw new Error(`Another organization already uses the slug ${spec.slug}; refusing to touch it.`);
  await owner.query(
    `INSERT INTO organizations (id, name, slug, auth_method, status, created_via, updated_at) VALUES ($1, $2, $3, 'EMAIL_CODE', 'ACTIVE', 'DEMO', now())
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, status = 'ACTIVE'`,
    [spec.id, spec.name, spec.slug],
  );
  for (const person of [spec.buyer, spec.seller]) {
    await owner.query(
      `INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET display_name = EXCLUDED.display_name, email = EXCLUDED.email`,
      [person.id, `pactlab|${person.id}`, person.name, person.email],
    );
  }
  await owner.query(`INSERT INTO users (id, auth0_subject, display_name) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`, [spec.reviewer.id, `pactlab|${spec.reviewer.id}`, spec.reviewer.name]);
  await owner.query(
    `INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'ORG_OWNER'), ($4, $2, $5, 'MEMBER')
     ON CONFLICT DO NOTHING`,
    [newId(), spec.id, spec.buyer.id, newId(), spec.reviewer.id],
  );
}

/** The seller (a guest) and the reviewer on a pact. */
async function addPactPeople(owner: OwnerSession, spec: DemoOrgSpec, dealId: string): Promise<void> {
  await owner.query(
    `INSERT INTO deal_memberships (id, organization_id, deal_id, user_id, role) VALUES ($1, $2, $3, $4, 'TARGET_CONTRIBUTOR'), ($5, $2, $3, $6, 'REVIEWER')
     ON CONFLICT (organization_id, deal_id, user_id) DO NOTHING`,
    [newId(), spec.id, dealId, spec.seller.id, newId(), spec.reviewer.id],
  );
}

/** Where a pack's demo files come from: the pinned GitHub commit when deployed, a generated folder in tests. Paths are under `<pack>/USD/`. */
export interface DemoDataSource {
  file(type: CompanyType, path: string): Promise<Buffer>;
  /** The file names in `documents/`. */
  documents(type: CompanyType): Promise<string[]>;
}

/** The public demo data at the pinned commit, over HTTPS (raw files, and the contents API for listings). */
export const githubDemoData: DemoDataSource = {
  async file(type, path) {
    const url = demoDataUrl(type, path);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Demo data not found: ${path} (${response.status})`);
    return Buffer.from(await response.arrayBuffer());
  },
  async documents(type) {
    const url = `https://api.github.com/repos/kuramach/pactlab-demo-data/contents/${packFor(type).slug}/USD/documents?ref=${DEMO_DATA_COMMIT}`;
    const response = await fetch(url, { headers: { accept: 'application/vnd.github+json' } });
    if (!response.ok) throw new Error(`Demo document list not found (${response.status})`);
    return ((await response.json()) as { name: string; type: string }[]).filter((entry) => entry.type === 'file').map((entry) => entry.name);
  },
};

type App = Awaited<ReturnType<typeof createApp>>;
interface People {
  readonly buyer: TenantContext;
  readonly seller: TenantContext;
  readonly reviewer: TenantContext;
}

/**
 * The Kafka demo (T-127): a software pact whose code and delivery sources are the real apache/kafka
 * repository and KAFKA project, recorded once. It shows a real integration end to end (commits,
 * pull requests, reviews, CI, Jira issues and the links between them) with no live call.
 */
export async function buildKafkaPact(app: App, owner: OwnerSession, lead: TenantContext, spec: DemoOrgSpec = DEMO_ORG): Promise<string> {
  const pacts = app.get(PactsService, { strict: false });
  const recordedOn = kafkaSnapshot().recordedAt.slice(0, 10);
  const started = await pacts.start(
    lead,
    {
      name: KAFKA_PACT,
      baseCurrency: 'USD',
      initiatedBy: 'BUYER',
      buyer: { name: 'Demo Capital (synthetic)', ownership: 'PRIVATE', ticker: null, exchange: null, website: null, companyType: null },
      seller: { name: `Apache Kafka (open source; real activity recorded ${recordedOn})`, ownership: 'PRIVATE', ticker: null, exchange: null, website: null, companyType: 'SOFTWARE_SAAS' },
      askingPrice: null,
      linkedSale: null,
      persona: 'VALUE_INVESTOR',
      packModules: [],
      lenses: null,
    },
    REQUEST_ID,
  );
  await addPactPeople(owner, spec, started.id);
  const buyer = { ...lead, dealIds: [...lead.dealIds, started.id as never] };
  return `${KAFKA_PACT}: ${await connectKafkaSources(app, buyer, started.id, recordedOn)}`;
}

/** One complete buyer-led pact for a pack, from data room to funds confirmed. Returns a line for the report. */
export async function buildPact(app: App, owner: OwnerSession, people: People, type: CompanyType, data: DemoDataSource, options: { closed?: boolean; spec?: DemoOrgSpec } = {}): Promise<string> {
  const spec = options.spec ?? DEMO_ORG;
  const pacts = app.get(PactsService, { strict: false });
  const documents = app.get(DocumentsService, { strict: false });
  const findings = app.get(FindingsService, { strict: false });
  const valuation = app.get(ValuationService, { strict: false });
  const pricing = app.get(PricingService, { strict: false });
  const close = app.get(CloseService, { strict: false });
  const name = pactName(type, options.closed === true);
  const done: string[] = [];
  // Each extra step reports what it did; one that fails says why and leaves the rest of the pact standing.
  const step = async (label: string, run: () => Promise<string>) => {
    try {
      done.push(await run());
    } catch (error) {
      done.push(`${label} FAILED (${error instanceof Error ? error.message : 'unknown error'})`);
    }
  };

  const started = await pacts.start(
    people.buyer,
    {
      name,
      baseCurrency: 'USD',
      initiatedBy: 'BUYER',
      buyer: { name: 'Demo Capital (synthetic)', ownership: 'PRIVATE', ticker: null, exchange: null, website: null, companyType: null },
      seller: { name: `${LABELS[type]} Target (synthetic)`, ownership: 'PRIVATE', ticker: null, exchange: null, website: null, companyType: type },
      askingPrice: demoAskingPrice(type),
      linkedSale: null,
      persona: 'VALUE_INVESTOR',
      packModules: [],
      lenses: null,
    },
    REQUEST_ID,
  );
  const dealId = started.id;
  await addPactPeople(owner, spec, dealId);
  const scoped = (person: TenantContext): TenantContext => ({ ...person, dealIds: [...person.dealIds, dealId as never] });
  const buyer = scoped(people.buyer);
  const seller = scoped(people.seller);
  const reviewer = scoped(people.reviewer);
  // Screening first: its verdict moves the pact out of SCREENING.
  await step('screening', () => screen(app, buyer, dealId, type));
  await step('team', () => team(owner, spec.id, dealId, spec.analyst));

  // The data room: one zip, unpacked and sorted by the intake; shared so the seller sees the documents too.
  // A syndication's room holds the sponsor's PPM, agreement and deck: the seller never sees the raise (T-106).
  // An SPV's room holds the vehicle's papers and side letters: the startup never sees them (T-141).
  const wall = type === 'MULTIFAMILY_SYNDICATION' || type === 'STARTUP_SPV';
  const zip = await data.file(type, 'dataroom.zip');
  await documents.uploadArchive(buyer, dealId, { fileName: 'dataroom.zip', contentBase64: zip.toString('base64'), retentionClass: 'DEAL_TERM', dataClass: 'BUSINESS', aiExcluded: false, shared: !wall }, REQUEST_ID);

  // The pack's extracts through the import pipeline (metrics, and the checks that run on import), as the pack acceptance tests load them.
  const imports = app.get(ImportsService, { strict: false });
  for (const target of packFor(type).importTargets) {
    const fileName = IMPORT_TARGET_DEFINITIONS[target].fileName;
    const query = uploadQuerySchema.parse({ system: 'pactlab_standard', fileName, ...(target === 'BILLING_INVOICE_LINE' ? {} : { target }) });
    const upload = await imports.upload(buyer, dealId, query, new Uint8Array(await data.file(type, fileName)), REQUEST_ID);
    await imports.import(buyer, dealId, upload.id, upload.suggestedMapping as never, REQUEST_ID);
  }
  // A pack's P&L by year (T-159, T-160, T-161, T-163, T-164, T-167, T-168), before the checks run so the multi-year trend reads every year.
  if (PNL_BY_YEAR_PACKS.includes(type)) await step('pnl', () => packPnl(app, buyer, dealId, data, type));
  const startYear = HISTORY_START_YEARS[type];
  if (startYear !== undefined) await step('history start', async () => { await app.get(MetricsService, { strict: false }).setHistoryStart(buyer, dealId, startYear, REQUEST_ID); return `history start: ${startYear}`; });
  // The paged documents some checks cite (PDFs, with the extracts' paged copy kept to the financial class).
  const uploaded: Record<string, string> = {};
  for (const file of (await data.documents(type)).filter((name) => name.endsWith('.pdf'))) {
    const pdf = await data.file(type, `documents/${file}`);
    const document = await documents.upload(buyer, dealId, { fileName: file, contentType: 'application/pdf', contentBase64: pdf.toString('base64'), retentionClass: 'DEAL_TERM', dataClass: file.startsWith('99-') ? 'FINANCIAL' : 'BUSINESS', aiExcluded: false, shared: !wall && !file.startsWith('99-') }, REQUEST_ID);
    uploaded[file] = document.id;
  }

  await step('sources', () => connectSources(app, buyer, dealId, type));

  // Pack rules draft findings from the imported extracts; the lead submits them and a second person accepts.
  // silent-ok: demo build; drafts that do not run leave the register as the pack's checks found it
  await findings.runPackRules(buyer, dealId, REQUEST_ID).catch(() => undefined);
  // Up to five accepted; the next asks for more support and the one after is rejected, so the register shows every outcome.
  const drafts = (await findings.list(buyer, dealId, { status: 'DRAFT', limit: 7 }, REQUEST_ID)).items;
  let accepted = 0;
  let decided = 0;
  const pricedIds: string[] = [];
  for (const draft of drafts) {
    try {
      let version = draft.version;
      // A drag needs a price before it can be accepted; the reviewer's range here is synthetic, staggered per finding.
      if (draft.direction === -1 && !draft.pricedRisk) {
        const low = 150_000 * (accepted + 1);
        const priced = await findings.update(buyer, dealId, draft.id, { expectedVersion: version, pricedRisk: { type: 'PRICE_REDUCTION', currency: 'USD', low: `${low}.00`, high: `${low * 2}.00`, basis: 'Reviewer estimate from the data room (synthetic demo).' } } as never, REQUEST_ID);
        version = (priced as { version: number }).version;
      }
      const submitted = await findings.review(buyer, dealId, draft.id, { expectedVersion: version, decision: 'SUBMITTED', rationale: 'Evidence checked (synthetic demo).' }, REQUEST_ID);
      decided += 1;
      if (decided === 6) {
        await findings.review(reviewer, dealId, draft.id, { expectedVersion: submitted.finding.version, decision: 'SUPPORT_REQUESTED', rationale: 'Please add the source schedule behind this figure (synthetic demo).' }, REQUEST_ID);
        continue;
      }
      if (decided === 7) {
        await findings.review(reviewer, dealId, draft.id, { expectedVersion: submitted.finding.version, decision: 'REJECTED', rationale: 'Explained by a one-off already in the price (synthetic demo).' }, REQUEST_ID);
        continue;
      }
      await findings.review(reviewer, dealId, draft.id, { expectedVersion: submitted.finding.version, decision: 'ACCEPTED', rationale: 'Confirmed against the data room (synthetic demo).' }, REQUEST_ID);
      accepted += 1;
      // Only priced risks move a price; value confirmations are shown without a link.
      if (draft.direction === -1) pricedIds.push(draft.id);
    } catch {
      // A draft that needs more than this demo provides stays a draft for the viewer to review.
    }
  }

  // After the accept loop, so the offering's planted defects stay drafts for the viewer to review.
  if (type === 'MULTIFAMILY_SYNDICATION') await step('syndication', () => syndication(app, buyer, dealId, data, uploaded));
  if (type === 'MUSIC_RIGHTS') await step('catalog', () => catalog(app, buyer, dealId, uploaded));
  if (type === 'ENERGY_GENERATION') await step('energy', () => energy(app, buyer, dealId, uploaded));
  if (type === 'MULTIFAMILY') await step('criticals', () => demoCriticals(app, buyer, dealId));
  if (type === 'MULTIFAMILY') await step('property', () => demoPropertyProfile(app, buyer, dealId));
  await step('claims', () => claims(app, buyer, dealId, pricedIds));
  await step('finances', () => finances(app, buyer, dealId));
  await step('regulatory', () => regulatory(app, buyer, dealId));

  // Scenarios tagged for the personas, then a persona evaluation and the active pricing.
  for (const scenario of scenarios(type, pricedIds)) await valuation.create(buyer, dealId, scenario, REQUEST_ID);
  if (type === 'VENTURE_RAISE') {
    await step('raise', () => raise(app, buyer, dealId));
    return `${name}: data room, ${accepted} findings accepted, scenarios (a raise has no buyer terms); ${done.join('; ')}`;
  }
  if (type === 'STARTUP_SPV') {
    await step('spv', () => spvVehicle(app, buyer, dealId));
    return `${name}: data room, ${accepted} findings accepted, scenarios (an SPV has no acquisition terms); ${done.join('; ')}`;
  }
  await step('sextant', () => sextant(app, buyer, dealId));
  await pricing.evaluate(buyer, dealId, { persona: 'VALUE_INVESTOR' }, REQUEST_ID);

  // Terms: proposed, the price countered by the seller, revised, then accepted in full.
  const drafted = await pricing.draftTerms(buyer, dealId, REQUEST_ID);
  const v1 = drafted.batches[0];
  if (!v1) return `${name}: terms could not be drafted`;
  await pricing.propose(buyer, dealId, v1.id, REQUEST_ID);
  const price = v1.terms[0];
  const counter: string | null = price ? new D(price.amount).times('1.04').toDecimalPlaces(2).toFixed(2) : null;
  await pricing.respond(
    seller,
    dealId,
    { responses: v1.terms.map((term) => (term.ordinal === 0 && counter ? { ordinal: 0, decision: 'COUNTER' as const, counterAmount: counter, note: 'Our floor, given the occupancy trend.' } : { ordinal: term.ordinal, decision: 'ACCEPT' as const, note: '' })) },
    REQUEST_ID,
  );
  const v2 = (await pricing.acceptCounters(buyer, dealId, v1.id, REQUEST_ID)) as { batches: { id: string; terms: { ordinal: number }[] }[] };
  const next = v2.batches[0];
  if (!next) return `${name}: counter could not be taken into a new version`;
  await pricing.propose(buyer, dealId, next.id, REQUEST_ID);
  await pricing.respond(seller, dealId, { responses: next.terms.map((term) => ({ ordinal: term.ordinal, decision: 'ACCEPT' as const, note: '' })) }, REQUEST_ID);

  // Both signatories sign off in Pactlab, and the closing checklist is worked to the end.
  await close.nameSignatory(buyer, dealId, 'BUYER', { userId: spec.buyer.id }, REQUEST_ID);
  await close.nameSignatory(seller, dealId, 'SELLER', { userId: spec.seller.id }, REQUEST_ID);
  // Before signing: the letter of intent from the agreed terms, and the committee's decision (T-124 demo coverage).
  await step('letter of intent', () => demoLetterOfIntent(app, buyer, seller, dealId));
  // Buyer protection at close (T-197): the confirmation pass, one recorded waiver, then the committee sees both by name.
  await step('evidence confirmation', () => demoConfirmation(app, buyer, dealId));
  await step('investment committee', () => demoCommittee(app, owner, spec, buyer, dealId));
  await close.signOff(buyer, dealId, next.id, REQUEST_ID);
  await close.signOff(seller, dealId, next.id, REQUEST_ID);
  await close.addItem(seller, dealId, { kind: 'CONDITION', title: 'Third-party consents delivered (synthetic)', ownerSide: 'SELLER' }, REQUEST_ID);
  const agreedPrice = counter ?? price?.amount ?? '1.00';
  await step('financing', () => demoFinancing(app, buyer, seller, dealId, agreedPrice));
  const withFunds = await close.addItem(buyer, dealId, { kind: 'FUNDS', title: 'Purchase price at completion', amount: agreedPrice, currency: 'USD' }, REQUEST_ID);
  const funds = withFunds.items.find((item) => item.kind === 'FUNDS');
  const condition = withFunds.items.find((item) => item.kind === 'CONDITION');
  if (funds) {
    await close.recordPayment(buyer, dealId, funds.id, { paidOn: new Date().toISOString().slice(0, 10), reference: 'WIRE-DEMO-001 (synthetic)', proofDocumentId: null }, REQUEST_ID);
    await close.tick(seller, dealId, funds.id, REQUEST_ID);
  }
  if (condition) await close.tick(seller, dealId, condition.id, REQUEST_ID);
  if (options.closed) {
    // A closed demo pact closed with every item confirmed or waived on the record (T-197).
    await step('waivers before close', () => demoWaiveOpen(app, buyer, dealId));
    await step('close', () => closeAndPostClose(app, people, dealId));
    return `${name}: data room, ${accepted} findings accepted, scenarios, persona pricing, terms agreed, both signed, funds confirmed; ${done.join('; ')}`;
  }
  return `${name}: data room, ${accepted} findings accepted, scenarios, persona pricing, terms countered and agreed, both signed, funds confirmed (ready to close); ${done.join('; ')}`;
}

/** The letter of intent (T-119): drafted from the agreed terms, sent in Pactlab, signed and countersigned. */
async function demoLetterOfIntent(app: App, buyer: TenantContext, seller: TenantContext, dealId: string): Promise<string> {
  const loi = app.get(LoiService, { strict: false });
  const drafted = await loi.draft(buyer, dealId, REQUEST_ID);
  const id = drafted.current?.id;
  if (!id) return 'letter of intent: not drafted';
  await loi.saveFields(buyer, dealId, id, { ...DEFAULT_LOI_FIELDS, governingLaw: 'the State of Delaware (synthetic)', targetSigningDate: null }, REQUEST_ID);
  await loi.send(buyer, dealId, id, 'IN_APP', REQUEST_ID);
  await loi.sign(buyer, dealId, id, REQUEST_ID);
  await loi.sign(seller, dealId, id, REQUEST_ID);
  return 'letter of intent countersigned, exclusivity running';
}

/** The confirmation pass (T-197) on a demo pact, and a waiver on its first open item, recorded with the reason. */
async function demoConfirmation(app: App, buyer: TenantContext, dealId: string): Promise<string> {
  const confirmation = app.get(ConfirmationService, { strict: false });
  const view = await confirmation.run(buyer, dealId, REQUEST_ID);
  const open = view.checklist.find((item) => item.state === 'OPEN' && item.canWaive);
  if (open) await confirmation.waive(buyer, dealId, { itemKey: open.key, reason: 'Accepted on the seller’s warranty and priced in the bid (synthetic demo).' }, REQUEST_ID);
  return `evidence confirmation: ${view.summary.confirmed} confirmed, ${view.summary.inconsistent} inconsistent, ${view.summary.unconfirmed} unconfirmed${open ? '; one item waived' : ''}`;
}

/** Before a demo pact closes: every item still open is waived by the deal lead, each with its reason (T-197). */
async function demoWaiveOpen(app: App, buyer: TenantContext, dealId: string): Promise<string> {
  const confirmation = app.get(ConfirmationService, { strict: false });
  const open = (await confirmation.view(buyer, dealId, REQUEST_ID)).checklist.filter((item) => item.state === 'OPEN' && item.canWaive);
  for (const item of open) await confirmation.waive(buyer, dealId, { itemKey: item.key, reason: 'Reviewed with counsel and accepted before close (synthetic demo).' }, REQUEST_ID);
  return `closing checklist: ${open.length} open item${open.length === 1 ? '' : 's'} waived before close`;
}

/** The demo's committee member: one per demo organization, its id derived from the organization's (no demo person ends in `c`). */
const committeeId = (spec: DemoOrgSpec) => `${spec.id.slice(0, -1)}c`;

/** The investment committee (T-118): a committee member is seated by the submission and approves with a condition. */
async function demoCommittee(app: App, owner: OwnerSession, spec: DemoOrgSpec, buyer: TenantContext, dealId: string): Promise<string> {
  const member = committeeId(spec);
  await owner.query(`INSERT INTO users (id, auth0_subject, display_name) VALUES ($1, $2, 'Demo Committee Chair (synthetic)') ON CONFLICT (id) DO NOTHING`, [member, `pactlab|${member}`]);
  await owner.query(
    `INSERT INTO organization_memberships (id, organization_id, user_id, role, investment_committee) VALUES ($1, $2, $3, 'MEMBER', true)
     ON CONFLICT (organization_id, user_id) DO UPDATE SET investment_committee = true, status = 'ACTIVE'`,
    [newId(), spec.id, member],
  );
  const ic = app.get(IcService, { strict: false });
  const submitted = await ic.submit(buyer, dealId, REQUEST_ID);
  const submission = submitted.submissions[0];
  if (!submission) return 'investment committee: not submitted';
  const chair: TenantContext = { organizationId: spec.id as never, userId: member as never, organizationRole: 'MEMBER', dealIds: [dealId as never] };
  await ic.decide(chair, dealId, submission.id, { decision: 'APPROVE_WITH_CONDITIONS', note: 'Approved at the agreed price (synthetic demo).', conditions: ['Confirm the key customer renewals before signing (synthetic).'] }, REQUEST_ID);
  return 'investment committee: pack submitted, approved with a condition';
}

/** A one-page synthetic PDF: what a lender letter looks like to the upload checks. */
const demoPdf = (title: string) => Buffer.from(`%PDF-1.4\n% ${title} (synthetic demo)\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n`).toString('base64');

/**
 * Buyer financing on a demo pact (T-117): equity and a committed loan covering the agreed price, the
 * letters behind both shared with the seller, and earnest money deposited, confirmed and applied at close.
 */
async function demoFinancing(app: App, buyer: TenantContext, seller: TenantContext, dealId: string, agreedPrice: string): Promise<string> {
  const financing = app.get(FinancingService, { strict: false });
  const equity = new D(agreedPrice).times('0.3').toDecimalPlaces(2).toFixed(2);
  const loan = new D(agreedPrice).minus(equity).toFixed(2);
  await financing.updatePlan(buyer, dealId, { commitmentExpectedBy: null, buyerNote: 'Lender relationship manager: synthetic contact (buyer-only).' }, REQUEST_ID);
  await financing.addTranche(buyer, dealId, { kind: 'CASH', amount: equity, currency: 'USD', status: 'PRE_QUALIFIED', label: 'Fund equity', buyerNote: 'Drawn from the fund’s committed capital (buyer-only).' }, REQUEST_ID);
  const withLoan = await financing.addTranche(buyer, dealId, { kind: 'CONVENTIONAL_DEBT', amount: loan, currency: 'USD', status: 'COMMITMENT_ISSUED', label: 'Senior term loan', buyerNote: 'Synthetic Bank, 5-year term (buyer-only).' }, REQUEST_ID);
  const tranches = withLoan.plans[0]?.tranches ?? [];
  for (const [purpose, kind, fileName] of [
    ['PROOF_OF_FUNDS', 'CASH', 'proof-of-funds.pdf'],
    ['COMMITMENT_LETTER', 'CONVENTIONAL_DEBT', 'lender-commitment-letter.pdf'],
  ] as const) {
    const tranche = tranches.find((entry) => entry.kind === kind);
    await financing.attach(buyer, dealId, { purpose, trancheId: tranche?.id ?? null, fileName, contentType: 'application/pdf', contentBase64: demoPdf(fileName) }, REQUEST_ID);
  }
  // A private statement the seller never sees, next to the two shared letters.
  const attached = await financing.attach(buyer, dealId, { purpose: 'BUYER_FINANCIALS', trancheId: null, fileName: 'fund-financial-statements.pdf', contentType: 'application/pdf', contentBase64: demoPdf('fund statements') }, REQUEST_ID);
  for (const document of attached.plans[0]?.documents ?? []) if (document.purpose !== 'BUYER_FINANCIALS') await financing.share(buyer, dealId, document.id, true, REQUEST_ID);
  const earnest = new D(agreedPrice).times('0.02').toDecimalPlaces(0).toFixed(2);
  await financing.setEscrow(buyer, dealId, { amount: earnest, currency: 'USD', holderKind: 'TITLE_COMPANY', holderName: 'Synthetic Title & Escrow Co.', depositDueOn: null, hardOn: null, refundConditions: 'Refundable if confirmatory diligence fails (synthetic).' }, REQUEST_ID);
  const receipt = await financing.attach(buyer, dealId, { purpose: 'ESCROW_RECEIPT', trancheId: null, fileName: 'escrow-receipt.pdf', contentType: 'application/pdf', contentBase64: demoPdf('escrow receipt') }, REQUEST_ID);
  const receiptId = receipt.plans[0]?.documents.find((document) => document.fileName === 'escrow-receipt.pdf')?.id ?? null;
  if (receiptId) await financing.share(buyer, dealId, receiptId, true, REQUEST_ID);
  const deposited = await financing.recordDeposit(buyer, dealId, { depositedOn: new Date().toISOString().slice(0, 10), reference: 'ESCROW-DEMO-001 (synthetic)', proofDocumentId: receiptId }, REQUEST_ID);
  const planId = deposited.plans[0]?.id;
  if (planId) {
    await financing.confirmDeposit(seller, dealId, planId, REQUEST_ID);
    await financing.disposition(seller, dealId, planId, 'APPLIED_AT_CLOSE', REQUEST_ID);
  }
  return 'financing: equity and a committed loan with shared letters, earnest money applied at close';
}

/** The demo build an organization was made from (T-124). */
export async function recordDemoBuild(owner: OwnerSession, organizationId: string, version: string): Promise<void> {
  await owner.query(`INSERT INTO demo_builds (organization_id, version, built_at) VALUES ($1, $2, now()) ON CONFLICT (organization_id) DO UPDATE SET version = EXCLUDED.version, built_at = now()`, [organizationId, version]);
}

export async function demoBuildOf(owner: OwnerSession, organizationId: string): Promise<string | null> {
  const result = await owner.query<{ version: string }>(`SELECT version FROM demo_builds WHERE organization_id = $1`, [organizationId]);
  return result.rows[0]?.version ?? null;
}

/** One seller-led Multifamily pact with a published teaser and its property facts. */
export async function buildTeaser(app: App, people: People): Promise<{ line: string; dealId: string }> {
  const pacts = app.get(PactsService, { strict: false });
  const listings = app.get(ListingsService, { strict: false });
  const started = await pacts.start(
    people.buyer,
    {
      name: SELLER_LED,
      baseCurrency: 'USD',
      initiatedBy: 'SELLER',
      buyer: null,
      seller: { name: 'Larkfield Residential (synthetic)', ownership: 'PRIVATE', ticker: null, exchange: null, website: null, companyType: 'MULTIFAMILY' },
      askingPrice: null,
      linkedSale: null,
      persona: null,
      packModules: [],
      lenses: null,
    },
    REQUEST_ID,
  );
  const lead = { ...people.buyer, dealIds: [...people.buyer.dealIds, started.id as never] };
  await listings.save(
    lead,
    started.id,
    {
      visibility: 'ANONYMOUS',
      codename: 'Project Larkfield',
      publicName: null,
      headline: '96-unit garden-style apartment community, Midwest (synthetic)',
      sector: 'Multifamily',
      region: 'Midwest, United States',
      sizeBand: '90–100 units',
      askingLow: '14000000',
      askingHigh: '16000000',
      askingCurrency: 'USD',
      summary: 'A stabilised garden-style community in three buildings. Synthetic demo listing: every name and figure is invented.',
      highlights: ['94% occupancy over twelve months', 'Value-add on unit interiors', 'Long-tenured on-site team'],
      indexable: false,
    },
    REQUEST_ID,
  );
  const proposals = await listings.lookupProperty(lead, started.id, { address: '1200 Larkfield Commons Dr, Columbus, OH 43215', country: 'US' }, REQUEST_ID);
  await listings.saveProperty(lead, started.id, { address: proposals.formattedAddress, facts: proposals.facts }, REQUEST_ID);
  await listings.setStatus(lead, started.id, { status: 'PUBLISHED' }, REQUEST_ID);
  return { line: `${SELLER_LED}: published teaser with property facts`, dealId: started.id };
}

/**
 * Seller success (T-196) on the seller-led Multifamily pact: the seller's extracts imported, the seller's own
 * findings reviewed as a buyer's diligence would read them, two valuation runs, then the price guidance, the
 * sell-fast posture with one move chosen, and the justification pack. Bidders never see any of it.
 */
async function demoSellerSuccess(app: App, owner: OwnerSession, spec: DemoOrgSpec, lead: TenantContext, reviewerPrincipal: TenantContext | null, dealId: string, data: DemoDataSource): Promise<string> {
  const scoped = (person: TenantContext): TenantContext => ({ ...person, dealIds: [...person.dealIds, dealId as never] });
  const seller = scoped(lead);
  await owner.query(`INSERT INTO deal_memberships (id, organization_id, deal_id, user_id, role) VALUES ($1, $2, $3, $4, 'REVIEWER') ON CONFLICT (organization_id, deal_id, user_id) DO NOTHING`, [newId(), spec.id, dealId, spec.reviewer.id]);
  const reviewer = scoped(reviewerPrincipal ?? lead);
  const imports = app.get(ImportsService, { strict: false });
  for (const target of packFor('MULTIFAMILY').importTargets) {
    const fileName = IMPORT_TARGET_DEFINITIONS[target].fileName;
    const query = uploadQuerySchema.parse({ system: 'pactlab_standard', fileName, ...(target === 'BILLING_INVOICE_LINE' ? {} : { target }) });
    const upload = await imports.upload(seller, dealId, query, new Uint8Array(await data.file('MULTIFAMILY', fileName)), REQUEST_ID);
    await imports.import(seller, dealId, upload.id, upload.suggestedMapping as never, REQUEST_ID);
  }
  const documents = app.get(DocumentsService, { strict: false });
  for (const file of (await data.documents('MULTIFAMILY')).filter((name) => name.endsWith('.pdf') && !name.startsWith('99-'))) {
    const pdf = await data.file('MULTIFAMILY', `documents/${file}`);
    await documents.upload(seller, dealId, { fileName: file, contentType: 'application/pdf', contentBase64: pdf.toString('base64'), retentionClass: 'DEAL_TERM', dataClass: 'BUSINESS', aiExcluded: false, shared: false }, REQUEST_ID);
  }
  const findings = app.get(FindingsService, { strict: false });
  await findings.runPackRules(seller, dealId, REQUEST_ID);
  const drafts = (await findings.list(seller, dealId, { status: 'DRAFT', limit: 20 }, REQUEST_ID)).items;
  const wanted = drafts.filter((draft) => draft.title === 'Deferred maintenance above the capital plan' || draft.title === 'Loss-to-lease (upside, not price)');
  const priced: string[] = [];
  for (const draft of wanted) {
    const submitted = await findings.review(seller, dealId, draft.id, { expectedVersion: draft.version, decision: 'SUBMITTED', rationale: 'Checked against the extracts (synthetic demo).' }, REQUEST_ID);
    await findings.review(reviewer, dealId, draft.id, { expectedVersion: submitted.finding.version, decision: 'ACCEPTED', rationale: 'Confirmed from the inspections and rent roll (synthetic demo).' }, REQUEST_ID);
    if (draft.direction === -1) priced.push(draft.id);
  }
  const metrics = await app.get(MetricsService, { strict: false }).packMetrics(seller, dealId, REQUEST_ID);
  const noi = metrics.metrics.find((metric) => metric.key === 't12_noi')?.value ?? '0';
  const valuation = app.get(ValuationService, { strict: false });
  for (const [name, capRate, links] of [
    ['Base: T-12 NOI at 5.5% (synthetic)', '0.055', []],
    ['Downside: T-12 NOI at 6.0% (synthetic)', '0.06', priced.map((findingId) => ({ findingId, point: 'HIGH' as const }))],
  ] as const) {
    const created = await valuation.create(seller, dealId, createScenarioSchema.parse({ name, values: { assumptions: { method: 'NOI_CAP_RATE', noi, capRate }, bridge: { cash: '0', debt: '0', debtLikeItems: '0', workingCapitalAdjustment: '0' }, findingLinks: links } }), REQUEST_ID);
    const scenario = (created as { scenario: { id: string; version: number } }).scenario;
    await valuation.run(seller, dealId, scenario.id, { expectedVersion: scenario.version }, REQUEST_ID);
  }
  const service = app.get(SellerService, { strict: false });
  await service.run(seller, dealId, REQUEST_ID);
  const fast = await service.setPosture(seller, dealId, { posture: 'SELL_FAST' }, REQUEST_ID);
  const move = fast.moves.find((entry) => entry.key === 'SHORT_EXCLUSIVITY') ?? fast.moves[0];
  if (move) await service.choose(seller, dealId, move.key, REQUEST_ID);
  const view = await service.draftPack(seller, dealId, REQUEST_ID);
  return `seller success: guidance from ${view.run?.derivedFrom.length ?? 0} valuation runs, sell fast${move ? ` with "${move.label}" chosen` : ''}, justification pack of ${view.pack?.items.length ?? 0} lines`;
}

/** Creates the organization, then whatever pacts are missing (all of them after `reset`). Returns the report lines. */
export async function runDemoOrg(
  app: App,
  owner: OwnerSession,
  prisma: PrismaClient,
  options: { types: readonly CompanyType[]; reset: boolean; data: DemoDataSource; spec?: DemoOrgSpec },
): Promise<string[]> {
  const { types, reset } = options;
  const spec = options.spec ?? DEMO_ORG;
  const report: string[] = [];
  await ensureDemoOrganization(owner, spec);
  const principal = (id: string) => resolvePrincipal(prisma, { subject: `pactlab|${id}`, externalOrganizationId: spec.id, issuer: 'PACTLAB' });
  const existing = await owner.query<{ id: string; name: string }>(`SELECT id, name FROM deals WHERE organization_id = $1 AND status <> 'DELETED'`, [spec.id]);
  if (reset && existing.rows.length > 0) {
    const lead = await principal(spec.buyer.id);
    if (!lead) throw new Error('The demo buyer cannot be resolved.');
    const deletion = app.get(DealDeletionService, { strict: false });
    for (const deal of existing.rows) await deletion.delete({ ...lead, dealIds: [...lead.dealIds, deal.id as never] }, deal.id, deal.name, REQUEST_ID);
    report.push(`reset: ${existing.rows.length} demo pacts deleted`);
  }
  if (reset) {
    // What a visitor may change outside the pacts goes back too: entered comparables (retired, then re-entered below) and organization settings.
    await owner.query(`UPDATE comparables SET status = 'RETIRED', retired_at = now(), retired_by = $2 WHERE organization_id = $1 AND origin = 'ENTERED' AND status = 'ACTIVE'`, [spec.id, spec.buyer.id]);
    await owner.query(`UPDATE organizations SET default_persona = NULL, trusted_session_max_hours = 168, updated_at = now() WHERE id = $1`, [spec.id]);
  }
  const have = new Set(reset ? [] : existing.rows.map((row) => row.name));
  // Entered comparables first, so every benchmark (and Sextant's anchors) has them.
  const owning = await principal(spec.buyer.id);
  if (owning) report.push(await enteredComparables(app, owning, types));
  for (const type of types) {
    for (const closed of pactVariants(type)) {
      const name = pactName(type, closed);
      if (have.has(name)) {
        report.push(`${name}: already present`);
        continue;
      }
      const [buyer, seller, reviewer] = await Promise.all([principal(spec.buyer.id), principal(spec.seller.id), principal(spec.reviewer.id)]);
      if (!buyer || !reviewer) throw new Error('The demo people cannot be resolved.');
      // Before the first pact the seller is on nothing yet; a guest context resolves once they are.
      const sellerContext = seller ?? { organizationId: spec.id, userId: spec.seller.id, organizationRole: 'GUEST', dealIds: [] };
      try {
        report.push(await buildPact(app, owner, { buyer, seller: sellerContext as TenantContext, reviewer }, type, options.data, { closed, spec }));
      } catch (error) {
        report.push(`${name}: FAILED (${error instanceof Error ? error.message : 'unknown error'})`);
      }
    }
  }
  if (!have.has(SELLER_LED) && types.includes('MULTIFAMILY')) {
    const buyer = await principal(spec.buyer.id);
    if (buyer) {
      try {
        const teaser = await buildTeaser(app, { buyer, seller: buyer, reviewer: buyer });
        report.push(teaser.line);
        // handled: an operator run; the step's failure is in the run's report
        report.push(await bidProcess(app, owner, buyer, teaser.dealId, spec.bidders, (userId) => principal(userId)).catch((error: unknown) => `bid process FAILED (${error instanceof Error ? error.message : 'unknown error'})`));
        // The seller's own layer (T-196): guidance, sell fast with a move chosen, and the justification pack.
        const reviewer = await principal(spec.reviewer.id);
        // handled: an operator run; the step's failure is in the run's report
        report.push(await demoSellerSuccess(app, owner, spec, buyer, reviewer, teaser.dealId, options.data).catch((error: unknown) => `seller success FAILED (${error instanceof Error ? error.message : 'unknown error'})`));
      } catch (error) {
        report.push(`${SELLER_LED}: FAILED (${error instanceof Error ? error.message : 'unknown error'})`);
      }
    }
  }
  // The real-integration demo (T-127): only where the snapshot ships, for the software pack.
  if (!have.has(KAFKA_PACT) && types.includes('SOFTWARE_SAAS') && hasKafkaSnapshot()) {
    const buyer = await principal(spec.buyer.id);
    if (buyer) {
      try {
        report.push(await buildKafkaPact(app, owner, buyer, spec));
      } catch (error) {
        report.push(`${KAFKA_PACT}: FAILED (${error instanceof Error ? error.message : 'unknown error'})`);
      }
    }
  }
  // The verified-source pacts (T-200c/T-200n): cooked books and their clean twin, with the software pack. Silent when present.
  if (types.includes('SOFTWARE_SAAS')) {
    for (const pact of VERIFIED_DEMO_PACTS) {
      if (have.has(pact.name)) continue;
      const buyer = await principal(spec.buyer.id);
      if (!buyer) continue;
      try {
        report.push(await buildVerifiedSourcePact(app, buyer, pact, (dealId) => addPactPeople(owner, spec, dealId), () => principal(spec.seller.id)));
      } catch (error) {
        report.push(`${pact.name}: FAILED (${error instanceof Error ? error.message : 'unknown error'})`);
      }
    }
  }
  // Reports last, so they hold the finished pacts.
  const lead = await principal(spec.buyer.id);
  if (lead && report.some((line) => !line.endsWith('already present'))) {
    const main = (await owner.query<{ id: string }>(`SELECT id FROM deals WHERE organization_id = $1 AND name = $2 AND status <> 'DELETED'`, [spec.id, pactName(types[0] ?? 'SOFTWARE_SAAS')])).rows[0];
    // handled: an operator run; the step's failure is in the run's report
    report.push(await reports(app, lead, main?.id ?? null).catch((error: unknown) => `reports FAILED (${error instanceof Error ? error.message : 'unknown error'})`));
  }
  // Foresight prepares itself the first time each pact's tab is opened.
  // A complete build from scratch records which demo build it is (T-124), so the sweep can tell when it is stale.
  if ((reset || existing.rows.length === 0) && !report.some((line) => line.includes('FAILED'))) await recordDemoBuild(owner, spec.id, demoBuildVersion(types));
  return report;
}

/** What a deployed demo run needs: the app wired for demos, the owner session and the packs to build. Shared with demo-pool.ts. */
export async function openDemoRuntime(options: { emailSender?: EmailSender } = {}): Promise<{ app: App; owner: pg.Client; prisma: PrismaClient; types: CompanyType[]; environment: string; close: () => Promise<void> }> {
  applyDatabaseUrls();
  const config = loadConfig(apiEnvSchema);
  const ownerUrl = process.env['DATABASE_MIGRATION_URL'];
  if (!ownerUrl) throw new Error('DATABASE_MIGRATION_URL is required (the schema owner creates the demo organization).');
  const objectStore =
    config.APP_ENV === 'local' && config.DOCUMENT_STORE_DIR
      ? new FileSystemObjectStore(config.DOCUMENT_STORE_DIR)
      : config.DOCUMENT_STORE === 's3' && config.DOCUMENT_BUCKET && config.DOCUMENT_KMS_KEY_ID
        ? new S3ObjectStore(new S3Client({ region: config.AWS_REGION }), config.DOCUMENT_BUCKET, config.DOCUMENT_KMS_KEY_ID)
        : null;
  if (!objectStore) throw new Error('The demo organization needs the document store (DOCUMENT_STORE_DIR locally, or the S3 store when deployed).');

  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  const prisma = createPrismaClient({ connectionString: config.DATABASE_URL });
  const synthetic = { modelId: 'synthetic-fixture', effort: 'low' } as const;
  // Every pack outside production; the released ones on live.
  const types = COMPANY_TYPES.filter((type) => type !== 'OTHER' && (config.APP_ENV !== 'production' || isReleasedCompanyType(type)));
  const app = await createApp({
    prisma,
    identityVerifier: new DisabledIdentityVerifier(),
    logger: createLogger('demo-org', { level: 'warn' }),
    uploads: { objectStore, malwareScanner: new SignatureMalwareScanner(), importQueue: null },
    documents: {
      objectStore,
      malwareScanner: new SignatureMalwareScanner(),
      gateway: new TransportClaudeGateway({ transport: new ScriptedModelTransport(demoModelResponse), registry: defaultPromptRegistry(), routes: { balanced: synthetic, deep_review: synthetic, fast: synthetic } }),
    },
    // The demo pacts may use packs not yet released here; the script, not the environment, decides which.
    packPreview: true,
    property: new FixturePropertyProvider(),
    signing: { fixture: false, docusign: null },
    // The showcase (T-202) passes a capturing sender: confirmation requests are kept in memory, never delivered.
    ...(options.emailSender ? { emailLogin: { tokenSecret: config.AUTH_TOKEN_SECRET, emailSender: options.emailSender } } : {}),
  });
  return {
    app,
    owner,
    prisma,
    types,
    environment: config.APP_ENV,
    close: async () => {
      await app.close();
      await owner.end();
    },
  };
}

/** The run: environment checks, then the organization, then whatever pacts are missing. */
async function main(): Promise<void> {
  const reset = process.argv.includes('--reset');
  const runtime = await openDemoRuntime();
  let report: string[];
  try {
    report = await runDemoOrg(runtime.app, runtime.owner, runtime.prisma, { types: runtime.types, reset, data: githubDemoData });
  } finally {
    await runtime.close();
  }
  process.stdout.write(`Demo organization "${DEMO_ORG.name}" (${runtime.environment}): sign in as ${DEMO_ORG.buyer.email} (buyer) or ${DEMO_ORG.seller.email} (seller).\n${report.map((line) => ` - ${line}`).join('\n')}\n`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  await main();
}
