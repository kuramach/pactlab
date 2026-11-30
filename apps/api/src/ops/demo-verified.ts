/**
 * The verified-sources demo pacts (T-200c, ADR 0078 §9): "Cooked books demo (synthetic)" from the synthetic
 * QuickBooks company `northwind-cooked`, and its clean twin from `northwind-clean`. On each, the seller
 * connects the fixture company as a verified source (a real pull through the fixture transport), the buyer
 * imports the company's Stripe export, and the buyer runs forensics. Every planted defect of the cooked
 * books surfaces as one cited draft; the clean twin raises none and its revenue is level 5 (verified
 * against Stripe). Synthetic only; no live call.
 *
 * Not yet called from `runDemoOrg`: the demo seller is a pact guest (ADR 0014), and the sync engine's job
 * context refuses a requester without an organization membership, so the seller's pull fails
 * (reproduced in verified-sources.api.test.ts). T-200j fixes that and wires these pacts in.
 */
import { uploadQuerySchema } from '@pactlab/contracts';
import { quickBooksFixtureStripeExport, type QuickBooksFixtureCompany } from '@pactlab/connectors';
import type { TenantContext } from '@pactlab/domain';
import type { createApp } from '../app';
import { ImportsService } from '../imports/imports.service';
import { PactsService } from '../pacts/pacts.service';
import { VerifiedSourcesService } from '../verified-sources/verified-sources.service';

type App = Awaited<ReturnType<typeof createApp>>;

export const VERIFIED_DEMO_PACTS = [
  { name: 'Cooked books demo (synthetic)', company: 'northwind-cooked' },
  { name: 'Clean books demo (synthetic)', company: 'northwind-clean' },
] as const satisfies readonly { name: string; company: QuickBooksFixtureCompany }[];

/** The synthetic target both companies claim to be; its legal name matches the clean file's only. */
export const VERIFIED_DEMO_TARGET = 'Northwind Analytics, Inc. (synthetic)';

/**
 * One verified-source pact. `addPeople` puts the seller (a guest contributor) and the reviewer on it;
 * `seller` resolves the seller once they are on it. Returns a line for the report.
 */
export async function buildVerifiedSourcePact(
  app: App,
  lead: TenantContext,
  pact: (typeof VERIFIED_DEMO_PACTS)[number],
  addPeople: (dealId: string) => Promise<void>,
  seller: () => Promise<TenantContext | null>,
): Promise<string> {
  const requestId = `ops-demo-org-verified-${pact.company}`;
  const started = await app.get(PactsService, { strict: false }).start(
    lead,
    {
      name: pact.name,
      baseCurrency: 'USD',
      initiatedBy: 'BUYER',
      buyer: { name: 'Demo Capital (synthetic)', ownership: 'PRIVATE', ticker: null, exchange: null, website: null, companyType: null },
      seller: { name: VERIFIED_DEMO_TARGET, ownership: 'PRIVATE', ticker: null, exchange: null, website: null, companyType: 'SOFTWARE_SAAS' },
      askingPrice: null,
      linkedSale: null,
      persona: null,
      packModules: [],
    },
    requestId,
  );
  const dealId = started.id;
  await addPeople(dealId);
  const scoped = (person: TenantContext): TenantContext => ({ ...person, dealIds: [...person.dealIds, dealId as never] });
  const buyer = scoped(lead);
  const contributor = await seller();
  if (!contributor) throw new Error('The demo seller cannot be resolved.');
  const verified = app.get(VerifiedSourcesService, { strict: false });
  // The seller grants the ledger: Pactlab pulls it server to server (the fixture transport, in the live shapes).
  const source = await verified.connect(scoped(contributor), dealId, { mode: 'FIXTURE', company: pact.company, via: 'PACT' }, requestId);
  // The company's Stripe export, the independent side of revenue.
  const imports = app.get(ImportsService, { strict: false });
  const upload = await imports.upload(
    buyer,
    dealId,
    uploadQuerySchema.parse({ system: 'stripe', fileName: 'stripe-invoice-lines.csv' }),
    new TextEncoder().encode(quickBooksFixtureStripeExport(pact.company)),
    requestId,
  );
  await imports.import(buyer, dealId, upload.id, upload.suggestedMapping as never, requestId);
  const run = await verified.runForensics(buyer, dealId, source.id, requestId);
  const flagged = run.results.filter((r) => r.outcome === 'FLAG').map((r) => r.check);
  const triangulation = run.results.find((r) => r.check === 'TRIANGULATION');
  return flagged.length
    ? `${pact.name}: ${run.drafted} cited drafts (${flagged.join(', ')})`
    : `${pact.name}: no drafts; ${triangulation?.outcome === 'PASS' ? triangulation.title : 'revenue not triangulated'}`;
}
