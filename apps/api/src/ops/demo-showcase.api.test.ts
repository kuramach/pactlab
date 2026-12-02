import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { defaultPromptRegistry, ScriptedModelTransport, TransportClaudeGateway } from '@pactlab/ai';
import { FixturePropertyProvider, type MarketRentProvider, type PropertyPhotoProvider, type PropertyRecordProvider } from '@pactlab/connectors';
import { operatorOps, prismaExecutor, resolvePrincipal } from '@pactlab/db';
import { createSyntheticTenant, startTestDatabase, type SyntheticTenant, type TestDatabase } from '@pactlab/db/testing';
import type { TenantContext } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { DisabledIdentityVerifier } from '../auth/identity';
import { ConnectionsOverviewService } from '../connections/connections-overview.service';
import { ConnectionsService } from '../connections/connections.service';
import { DEMO_FIXTURE_ONLY } from '../connections/fixture-only';
import { demoModelResponse } from '../demo-seed/seed';
import { DocumentSourcesService } from '../documents/document-sources.service';
import { InMemoryObjectStore } from '../documents/testing';
import { SignatureMalwareScanner } from '../documents/upload-policy';
import { VerifiedSourcesService } from '../verified-sources/verified-sources.service';
import { DealAccess } from '../deals/deal-access';
import { MarketRentsService } from '../market-rents/market-rents.service';
import { PropertyProfileService } from '../property-profile/property-profile.service';
import { CapturingEmailSender, RELEASED_CUSTOMERS, runShowcase, SHOWCASE_LEFT_OUT, SHOWCASE_ORG, SHOWCASE_PACTS } from './demo-showcase';

type Row = Record<string, unknown>;

/** The code a refused call carries (Nest exceptions keep it on the response body). */
async function refusalCode(call: Promise<unknown>): Promise<string | null> {
  try {
    await call;
    return null;
  } catch (error) {
    const response = (error as { getResponse?: () => unknown }).getResponse?.() as { code?: string } | undefined;
    return response?.code ?? (error as Error).message;
  }
}

describe('connector showcase (T-202, T-202b)', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let bystander: SyntheticTenant;
  let first: string[] = [];
  const mail = new CapturingEmailSender();
  const fetchSpy = vi.fn(async () => {
    throw new Error('No demo connection may make a network call.');
  });
  const realFetch = globalThis.fetch;
  const rows = async (sql: string, params: unknown[] = []) => ((await db.owner.query(sql, params)) as { rows: Row[] }).rows;
  const principal = async (id: string): Promise<TenantContext> => {
    const found = await resolvePrincipal(db.prisma, { subject: `pactlab|${id}`, externalOrganizationId: SHOWCASE_ORG.id, issuer: 'PACTLAB' });
    if (!found) throw new Error(`no principal for ${id}`);
    return found;
  };
  const dealOf = async (name: string) => String((await rows(`SELECT id FROM deals WHERE organization_id = $1 AND name = $2 AND status <> 'DELETED'`, [SHOWCASE_ORG.id, name]))[0]?.['id']);

  beforeAll(async () => {
    db = await startTestDatabase();
    bystander = await createSyntheticTenant(db.owner, 'Bystander');
    const synthetic = { modelId: 'synthetic-fixture', effort: 'low' } as const;
    const store = new InMemoryObjectStore();
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new DisabledIdentityVerifier(),
      logger: createLogger('api-test', { level: 'silent' }),
      uploads: { objectStore: store, malwareScanner: new SignatureMalwareScanner() },
      documents: {
        objectStore: store,
        malwareScanner: new SignatureMalwareScanner(),
        gateway: new TransportClaudeGateway({ transport: new ScriptedModelTransport(demoModelResponse), registry: defaultPromptRegistry(), routes: { balanced: synthetic, deep_review: synthetic, fast: synthetic } }),
      },
      property: new FixturePropertyProvider(),
      signing: { fixture: false, docusign: null },
      emailLogin: { tokenSecret: 'showcase-test-secret-'.padEnd(48, 'x'), emailSender: mail },
    });
    // Every demo connection uses its fixture transport: any network call fails the build and the test.
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    first = await runShowcase(app as never, db.owner as never, db.prisma, { reset: false, mail });
  }, 600_000);

  afterAll(async () => {
    globalThis.fetch = realFetch;
    await app?.close();
    await db?.stop();
  });

  it('builds the showcase organization, marked DEMO, with the Northwind pacts and Riverside Apartments, and no failure', async () => {
    expect(first.filter((line) => line.includes('FAILED'))).toEqual([]);
    const [org] = await rows(`SELECT name, slug, created_via FROM organizations WHERE id = $1`, [SHOWCASE_ORG.id]);
    expect(org).toEqual({ name: SHOWCASE_ORG.name, slug: SHOWCASE_ORG.slug, created_via: 'DEMO' });
    for (const pact of Object.values(SHOWCASE_PACTS)) expect(await dealOf(pact.name)).toMatch(/^[0-9a-f-]{36}$/);
    // Never a faked connector: what has not shipped is named, not built.
    for (const left of SHOWCASE_LEFT_OUT) expect(first).toContain(`left out: ${left.what}. ${left.why}`);
  });

  it('Northwind (clean): terms agreed and a letter of intent countersigned, exclusivity running', async () => {
    const dealId = await dealOf(SHOWCASE_PACTS.clean.name);
    const [letter] = await rows(`SELECT status, exclusivity_ends_at FROM loi_versions WHERE deal_id = $1 ORDER BY version DESC LIMIT 1`, [dealId]);
    expect(letter?.['status']).toBe('COUNTERSIGNED');
    expect(new Date(String(letter?.['exclusivity_ends_at'])).getTime()).toBeGreaterThan(Date.now());
  });

  it('the LOI seat reads the names the seller released and letters for the rest; it cannot release, and sees no other pact', async () => {
    const dealId = await dealOf(SHOWCASE_PACTS.clean.name);
    const verified = app.get(VerifiedSourcesService);
    const loi = await principal(SHOWCASE_ORG.loi.id);
    const ledger = (await verified.list(loi, dealId, 'test')).items.find((source) => source.provider === 'quickbooks')!;
    const view = await verified.disclosure(loi, dealId, ledger.id, {}, 'test');
    expect(view.stage).toBe('LOI');
    const named = view.customers.filter((customer) => customer.name !== null);
    expect(named).toHaveLength(RELEASED_CUSTOMERS);
    expect(named.every((customer) => customer.name?.endsWith('(synthetic)'))).toBe(true);
    expect(view.customers.length).toBeGreaterThan(RELEASED_CUSTOMERS);
    expect(view.customers.filter((customer) => customer.name === null).every((customer) => /^Customer [A-Z]+$/.test(customer.label))).toBe(true);
    // Every read that shows a name is audited as an unmasked read.
    expect(await rows(`SELECT 1 FROM audit_events WHERE deal_id = $1 AND action = 'disclosure.unmasked_read' AND actor_user_id = $2`, [dealId, SHOWCASE_ORG.loi.id])).not.toHaveLength(0);
    // Only the seller releases; the LOI seat has no seat on the other pacts.
    expect(await refusalCode(verified.release(loi, dealId, ledger.id, { scope: 'ALL', audience: 'BUYER' }, 'test'))).not.toBeNull();
    const cooked = await dealOf(SHOWCASE_PACTS.cooked.name);
    expect(await refusalCode(verified.list(loi, cooked, 'test'))).not.toBeNull();
  });

  it('Northwind (clean): the seller\'s folder finished in Pactlab Rinse came in at level 3, its hand entry a claim', async () => {
    const dealId = await dealOf(SHOWCASE_PACTS.clean.name);
    expect(await rows(`SELECT 1 FROM rinse_sets WHERE deal_id = $1`, [dealId])).not.toHaveLength(0);
    const provenance = await rows(`SELECT p.document_id FROM document_provenance p JOIN documents d ON d.id = p.document_id WHERE p.deal_id = $1 AND d.visibility = 'SHARED'`, [dealId]);
    expect(provenance.length).toBeGreaterThanOrEqual(3);
    expect(await rows(`SELECT 1 FROM deal_claims WHERE deal_id = $1 AND origin = 'HAND_SOURCED'`, [dealId])).toHaveLength(1);
  });

  it('Riverside Apartments: Buildium, the books and the rent account at level 4; the planted drafts cited once, nothing accepted', async () => {
    const dealId = await dealOf(SHOWCASE_PACTS.riverside.name);
    const lead = await principal(SHOWCASE_ORG.lead.id);
    const sources = (await app.get(VerifiedSourcesService).list(lead, dealId, 'test')).items;
    expect(new Set(sources.map((source) => source.provider))).toEqual(new Set(['buildium', 'quickbooks', 'plaid']));
    expect(sources.every((source) => source.trustLevel === 4 && source.mode === 'FIXTURE')).toBe(true);
    const flags = await rows(`SELECT check_name, finding_id FROM forensic_results WHERE deal_id = $1 AND outcome = 'FLAG'`, [dealId]);
    const checks = new Set(flags.map((row) => String(row['check_name'])));
    for (const check of ['LEASE_BACKDATING', 'OCCUPIED_NO_PAYMENTS', 'RENT_BUMP_CLUSTER']) expect(checks, check).toContain(check);
    for (const flag of flags) {
      expect(flag['finding_id'], String(flag['check_name'])).not.toBeNull();
      expect(await rows(`SELECT 1 FROM finding_evidence_links WHERE finding_id = $1`, [flag['finding_id']])).not.toHaveLength(0);
    }
    const drafts = await rows(`SELECT title, description FROM findings WHERE deal_id = $1 AND fingerprint LIKE 'forensics:%'`, [dealId]);
    expect(new Set(drafts.map((row) => row['title'])).size).toBe(drafts.length);
    expect(JSON.stringify(drafts)).not.toMatch(/\(synthetic\)/);
    expect(await rows(`SELECT 1 FROM findings WHERE deal_id = $1 AND status = 'ACCEPTED'`, [dealId])).toHaveLength(0);
    // The AppFolio export set came in through the import pipeline; market rents and photos from the fixtures.
    expect(await rows(`SELECT 1 FROM source_uploads WHERE deal_id = $1 AND status = 'IMPORTED'`, [dealId])).toHaveLength(3);
    expect(await rows(`SELECT 1 FROM evidence_items WHERE deal_id = $1 AND evidence_type = 'market.rent_estimate'`, [dealId])).not.toHaveLength(0);
    const [profile] = await rows(`SELECT record_source, photos_source, jsonb_array_length(photos) AS photos FROM deal_property_profiles WHERE deal_id = $1`, [dealId]);
    expect(String(profile?.['record_source'])).toMatch(/fixture/);
    expect(String(profile?.['photos_source'])).toMatch(/fixture/);
    expect(Number(profile?.['photos'])).toBeGreaterThan(0);
  });

  it('Riverside Apartments: tenants stay pseudonymised for the buyer until the seller releases them after an LOI; the seller sees names', async () => {
    const dealId = await dealOf(SHOWCASE_PACTS.riverside.name);
    const verified = app.get(VerifiedSourcesService);
    const lead = await principal(SHOWCASE_ORG.lead.id);
    const seller = await principal(SHOWCASE_ORG.seller.id);
    const buildium = (await verified.list(lead, dealId, 'test')).items.find((source) => source.provider === 'buildium')!;
    const buyerView = await verified.propertyDisclosure(lead, dealId, buildium.id, 'test');
    expect(buyerView).toMatchObject({ stage: 'NDA', viewer: 'BUYER' });
    const occupied = buyerView.units.find((unit) => unit.status === 'occupied')!;
    expect(occupied.label).toMatch(/^Unit [A-Z]-\d+$/);
    expect(occupied.tenantLabel).toMatch(/^Tenant \d+$/);
    expect(JSON.stringify(buyerView)).not.toContain('(synthetic)');
    for (const seat of [SHOWCASE_ORG.analyst.id, SHOWCASE_ORG.teaser.id, SHOWCASE_ORG.cleanTeam.id])
      expect(JSON.stringify(await verified.propertyDisclosure(await principal(seat), dealId, buildium.id, 'test'))).not.toContain('(synthetic)');
    // The seller's own view names the tenants; a release before the LOI still names no one to the buyer.
    expect((await verified.propertyDisclosure(seller, dealId, buildium.id, 'test')).units.find((unit) => unit.status === 'occupied')?.tenant).toMatch(/\(synthetic\)$/);
    expect(await refusalCode(verified.release(lead, dealId, buildium.id, { scope: 'ALL', audience: 'BUYER' }, 'test'))).not.toBeNull();
    // Another tenant reads none of it.
    expect(await refusalCode(verified.propertyDisclosure(bystander.context, dealId, buildium.id, 'test'))).not.toBeNull();
    expect(await rows(`SELECT 1 FROM evidence_items WHERE deal_id = $1 AND visibility <> 'SELLER_RESTRICTED' AND connection_id = $2`, [dealId, buildium.id])).toHaveLength(0);
  });

  it('a demo organization never reaches RentCast or Google Maps, whatever keys the environment holds; another organization does', async () => {
    const live = (name: string) => ({ name, version: 'live-stub', mode: 'LIVE' as const });
    const refuse = async () => {
      throw new Error('A demo organization must never call a live provider.');
    };
    const rents = { ...live('RentCast (live stub)'), estimateRent: vi.fn(refuse) } as unknown as MarketRentProvider;
    const records = { ...live('RentCast records (live stub)'), fetchRecord: vi.fn(refuse) } as unknown as PropertyRecordProvider;
    const photos = { ...live('Google Maps (live stub)'), photos: vi.fn(refuse), image: vi.fn(refuse) } as unknown as PropertyPhotoProvider;
    const access = new DealAccess(db.prisma);
    const market = new MarketRentsService(db.prisma, access, rents, null);
    const profile = new PropertyProfileService(db.prisma, access, records, photos);
    const dealId = await dealOf(SHOWCASE_PACTS.riverside.name);
    const lead = await principal(SHOWCASE_ORG.lead.id);
    expect((await market.status(lead, dealId, 'test')).source).toMatch(/fixture/);
    await profile.refreshPhotos(lead, dealId, 'test');
    const view = await profile.populate(lead, dealId, null, 'test');
    expect(view.metadata.source).toMatch(/fixture/);
    expect(view.photos.source).toMatch(/fixture/);
    expect((await profile.photoImage(lead, dealId, 0, 'test')).bytes.length).toBeGreaterThan(0);
    expect(rents.estimateRent).not.toHaveBeenCalled();
    expect(records.fetchRecord).not.toHaveBeenCalled();
    expect(photos.photos).not.toHaveBeenCalled();
    // An ordinary organization keeps its configured provider.
    expect((await market.status(bystander.context, bystander.dealId, 'test')).source).toBe('RentCast (live stub)');
  });

  it('made no network call, and sent no email: the bank confirmation went to a capturing sender only', async () => {
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mail.sent.map((message) => message.to)).toEqual(['confirmations@bank.example']);
  });

  it('every source on the clean pact is connected, synthetic, with a recent sync', async () => {
    const lead = await principal(SHOWCASE_ORG.lead.id);
    const overview = await app.get(ConnectionsOverviewService).overview(lead, { limit: 100 });
    expect(overview.fixtureOnly).toBe(true);
    const clean = overview.items.filter((item) => item.dealName === SHOWCASE_PACTS.clean.name);
    expect(new Set(clean.map((item) => item.provider))).toEqual(new Set(['quickbooks', 'plaid', 'billing_upload', 'hubspot', 'salesforce', 'github', 'jira', 'mcp', 'google-drive', 'external-agent']));
    for (const item of clean) {
      expect(item.synthetic || item.provider === 'billing_upload' || item.provider === 'external-agent', item.provider).toBe(true);
      expect(item.status, item.provider).toBe('CONNECTED');
      expect(item.lastSyncAt, item.provider).not.toBeNull();
    }
    expect(clean.find((item) => item.provider === 'quickbooks')).toMatchObject({ trustLevel: 4, verifiedSource: true });
    // Keyset pages: no row twice, the total holds.
    const page = await app.get(ConnectionsOverviewService).overview(lead, { limit: 3 });
    const next = await app.get(ConnectionsOverviewService).overview(lead, { limit: 3, cursor: page.nextCursor! });
    expect(page.total).toBe(overview.total);
    expect(next.items.map((item) => item.id).filter((id) => page.items.some((item) => item.id === id))).toEqual([]);
  });

  it('Northwind (clean): the revenue climbs the ladder: typed (1), uploaded (2), pulled (4), triangulated (5)', async () => {
    const dealId = await dealOf(SHOWCASE_PACTS.clean.name);
    const lead = await principal(SHOWCASE_ORG.lead.id);
    const verified = app.get(VerifiedSourcesService);
    const ledger = (await verified.list(lead, dealId, 'test')).items.find((source) => source.provider === 'quickbooks')!;
    const view = await verified.disclosure(lead, dealId, ledger.id, {}, 'test');
    expect(view.trust.level).toBe(5);
    expect(view.trust.label).toMatch(/verified against/);
    const [claim] = await rows(`SELECT statement FROM deal_claims WHERE deal_id = $1 AND statement LIKE 'Seller, typed%'`, [dealId]);
    expect(String(claim?.['statement'])).toMatch(/revenue was USD \d/);
    expect(await rows(`SELECT 1 FROM connections WHERE deal_id = $1 AND provider = 'billing_upload'`, [dealId])).toHaveLength(1);
    // Everything agrees: no forensic or triangulation check flags anything on the clean books.
    expect(await rows(`SELECT check_name FROM forensic_results WHERE deal_id = $1 AND outcome = 'FLAG'`, [dealId])).toEqual([]);
  });

  it('Northwind (cooked): each flag is one cited draft, nothing accepted, and the bank disagreed', async () => {
    const dealId = await dealOf(SHOWCASE_PACTS.cooked.name);
    const flags = await rows(`SELECT check_name, finding_id FROM forensic_results WHERE deal_id = $1 AND outcome = 'FLAG'`, [dealId]);
    const checks = new Set(flags.map((row) => String(row['check_name'])));
    for (const check of ['COMPANY_AGE', 'POSTING_LAG', 'IDENTITY', 'TRIANGULATION']) expect(checks, check).toContain(check);
    for (const flag of flags) {
      expect(flag['finding_id'], String(flag['check_name'])).not.toBeNull();
      expect(await rows(`SELECT 1 FROM finding_evidence_links WHERE finding_id = $1`, [flag['finding_id']])).not.toHaveLength(0);
    }
    expect(await rows(`SELECT 1 FROM findings WHERE deal_id = $1 AND status = 'ACCEPTED'`, [dealId])).toHaveLength(0);
    const [answer] = await rows(`SELECT status, answer FROM third_party_confirmations WHERE deal_id = $1`, [dealId]);
    expect(answer).toMatchObject({ status: 'ANSWERED', answer: 'DISAGREED' });
  });

  it('a re-run adds nothing, and "Sync now" on any demo connection re-runs the fixture pull with nothing new', { timeout: 300_000 }, async () => {
    const before = await rows(`SELECT (SELECT count(*) FROM findings f JOIN deals d ON d.id = f.deal_id WHERE d.organization_id = $1)::int AS findings, (SELECT count(*) FROM evidence_items e JOIN deals d ON d.id = e.deal_id WHERE d.organization_id = $1)::int AS evidence`, [SHOWCASE_ORG.id]);
    const again = await runShowcase(app as never, db.owner as never, db.prisma, { reset: false, mail });
    for (const pact of Object.values(SHOWCASE_PACTS)) expect(again).toContain(`${pact.name}: already present`);
    const dealId = await dealOf(SHOWCASE_PACTS.clean.name);
    const lead = await principal(SHOWCASE_ORG.lead.id);
    const seller = await principal(SHOWCASE_ORG.seller.id);
    const verified = app.get(VerifiedSourcesService);
    for (const source of (await verified.list(seller, dealId, 'test')).items) await verified.pull(seller, dealId, source.id, `sync-now-${source.id}`);
    const connections = app.get(ConnectionsService);
    for (const connection of await connections.list(lead, dealId, 'test'))
      if (['github', 'jira', 'mcp'].includes(connection.provider)) await connections.requestSync(lead, dealId, connection.id, `sync-now-${connection.id}`, 'test');
    const documents = app.get(DocumentSourcesService);
    const [room] = await rows(`SELECT id FROM document_sources WHERE deal_id = $1`, [dealId]);
    await documents.sync(lead, dealId, String(room?.['id']), 'sync-now-room');
    const after = await rows(`SELECT (SELECT count(*) FROM findings f JOIN deals d ON d.id = f.deal_id WHERE d.organization_id = $1)::int AS findings, (SELECT count(*) FROM evidence_items e JOIN deals d ON d.id = e.deal_id WHERE d.organization_id = $1)::int AS evidence`, [SHOWCASE_ORG.id]);
    expect(after).toEqual(before);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('fixture mode is enforced server-side: no demo connection can go live, no live sign-in can start', async () => {
    const dealId = await dealOf(SHOWCASE_PACTS.clean.name);
    const lead = await principal(SHOWCASE_ORG.lead.id);
    const seller = await principal(SHOWCASE_ORG.seller.id);
    const connections = app.get(ConnectionsService);
    const github = (await connections.list(lead, dealId, 'test')).find((connection) => connection.provider === 'github')!;
    expect(await refusalCode(connections.setMode(lead, dealId, github.id, { mode: 'LIVE', credentialRef: 'secretref:demo/none' }, 'test'))).toBe(DEMO_FIXTURE_ONLY);
    const live = { provider: 'github', displayName: 'Live', mode: 'LIVE', credentialRef: 'secretref:demo/none', config: { repository: 'acme/app' } } as const;
    expect(await refusalCode(connections.create(lead, dealId, live as never, 'test'))).toBe(DEMO_FIXTURE_ONLY);
    const verified = app.get(VerifiedSourcesService);
    expect(await refusalCode(verified.startConsent(seller, dealId, { via: 'PACT' } as never, 'test'))).toBe(DEMO_FIXTURE_ONLY);
    expect(await refusalCode(verified.startBankLink(seller, dealId, { via: 'PACT' }, 'test'))).toBe(DEMO_FIXTURE_ONLY);
    const documents = app.get(DocumentSourcesService);
    expect(await refusalCode(documents.connect(lead, dealId, { provider: 'onedrive', mode: 'LIVE', displayName: 'Live', folder: 'x', token: 'not-a-real-token' }, 'test'))).toBe(DEMO_FIXTURE_ONLY);
    // A demo organization reads live connectors off, whatever its flags; an ordinary organization is unaffected.
    expect((await operatorOps.organizationFlags(prismaExecutor(db.prisma), SHOWCASE_ORG.id, SHOWCASE_ORG.lead.id)).liveConnectors).toBe(false);
    expect(await operatorOps.organizationFixtureOnly(prismaExecutor(db.prisma), SHOWCASE_ORG.id, SHOWCASE_ORG.seller.id)).toBe(true);
    expect(await operatorOps.organizationFixtureOnly(prismaExecutor(db.prisma), bystander.organizationId, bystander.userId)).toBe(false);
    // Only the organization's own members and guests get an answer.
    expect(await operatorOps.organizationFixtureOnly(prismaExecutor(db.prisma), SHOWCASE_ORG.id, bystander.userId)).toBe(false);
  });

  it('the overview is for the deal team: a guest seller is refused, another tenant sees none of it', async () => {
    const seller = await principal(SHOWCASE_ORG.seller.id);
    expect(await refusalCode(app.get(ConnectionsOverviewService).overview(seller, { limit: 50 }))).not.toBeNull();
    const theirs = await app.get(ConnectionsOverviewService).overview(bystander.context, { limit: 100 });
    expect(theirs.fixtureOnly).toBe(false);
    expect(theirs.items.some((item) => item.dealName.startsWith('Northwind'))).toBe(false);
  });
});
