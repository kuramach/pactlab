import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newId } from '@pactlab/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startAcceptanceDeal, type AcceptanceDeal, type Body } from '../packs/acceptance-kit';

type Source = { kind: string; label: string; documentId: string | null; pageNumber: number | null; evidenceItemIds: string[] };
type Figure = { key: string; kind: string; label: string; status: string; reason: string; handSourced: boolean; sources: Source[]; findingId: string | null; claim: { status: string; origin: string } | null };
type Item = { key: string; kind: string; title: string; state: string; evidence: Source[]; waiver: { reason: string; byName: string; at: string } | null; canWaive: boolean };
type View = { run: { id: string; stale: boolean } | null; figures: Figure[]; checklist: Item[]; integrity: unknown[]; summary: Record<string, number> };

const lineKind = (account: string) => (/revenue/i.test(account) ? 'REVENUE' : /^cost of/i.test(account) ? 'COGS' : 'OPEX');

/**
 * T-197 acceptance on the hotels demo pact (pactlab-demo-data/hotels/USD), whose planted defect (b) is
 * the deck's RevPAR index of 112 against the STR report's 97. The confirmation pass catches it as an
 * inconsistent figure naming the pages compared, with a finding raised; its checklist item cannot
 * complete without a waiver. A confirmed figure completes from its evidence; a hand-sourced entry stays
 * an unconfirmed claim until documentary evidence replaces it; every waiver records who, when and why and
 * reaches the investment committee; the seller sees none of it.
 */
describe('evidence confirmation and the closing checklist (T-197)', { timeout: 120_000 }, () => {
  let deal: AcceptanceDeal;
  const base = () => `/v1/deals/${deal.dealId}/confirmation`;
  const run = async () => {
    const response = await deal.call('POST', `${base()}/run`, 'lead');
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body as unknown as View;
  };
  const view = async (who = 'lead') => (await deal.call('GET', base(), who)).body as unknown as View;
  let handClaimId = '';

  beforeAll(async () => {
    deal = await startAcceptanceDeal('HOTELS', 'USD');
    const csv = readFileSync(join(deal.folder, 'pnl.csv'), 'utf8');
    const uploaded = await deal.upload(`/v1/deals/${deal.dealId}/uploads?target=FINANCIAL_PNL&system=pactlab_standard&fileName=pnl.csv`, 'lead', csv);
    expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(201);
    const accounts = csv.trim().split('\n').slice(1).map((row) => row.split(',')[0] ?? '');
    const mapping = { ...(uploaded.body['suggestedMapping'] as Body), lineKinds: Object.fromEntries(accounts.map((account) => [account, lineKind(account)])) };
    expect((await deal.call('POST', `/v1/deals/${deal.dealId}/uploads/${uploaded.body['id'] as string}/import`, 'lead', { mapping })).status).toBe(200);
    expect((await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead')).status).toBe(200);
    // A Rinse hand-sourced entry: a seller claim, never documentary evidence (T-178).
    const lead = await deal.ownerQuery(`SELECT user_id FROM deal_memberships WHERE deal_id = $1 AND role = 'DEAL_LEAD' LIMIT 1`, [deal.dealId]);
    const org = await deal.ownerQuery(`SELECT organization_id FROM deals WHERE id = $1`, [deal.dealId]);
    handClaimId = newId();
    await deal.ownerQuery(
      `INSERT INTO deal_claims (id, organization_id, deal_id, statement, source, origin, created_by, updated_by) VALUES ($1, $2, $3, 'Occupancy schedule: 91% in September 2026 (synthetic)', 'Pactlab Rinse; not documentary evidence', 'HAND_SOURCED', $4, $4)`,
      [handClaimId, org.rows[0]?.['organization_id'], deal.dealId, lead.rows[0]?.['user_id']],
    );
  }, 240_000);
  afterAll(async () => deal?.close());

  it('catches the planted inconsistency: the figure names the pages compared, a finding is raised, and the item needs a waiver', async () => {
    const before = await view();
    expect(before.run).toBeNull();
    const result = await run();
    expect(result.run).toMatchObject({ stale: false });
    const revpar = result.figures.find((figure) => figure.kind === 'CLAIM' && /RevPAR index/i.test(figure.label));
    expect(revpar, JSON.stringify(result.figures.map((figure) => figure.label))).toMatchObject({ status: 'INCONSISTENT', claim: { status: 'CONTRADICTED', origin: 'PACK_RULE' } });
    const pages = revpar?.sources.filter((source) => source.kind === 'DOCUMENT_PAGE') ?? [];
    expect(pages.length).toBeGreaterThan(0);
    for (const page of pages) expect(page.label).toMatch(/\.pdf, page \d+$/);
    // The finding is the pack rule's own, linked from the claim: one finding, never a duplicate.
    const findings = (await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as { id: string; title: string }[];
    expect(findings.find((finding) => finding.id === revpar?.findingId)?.title).toBe('STR report contradicts the deck: RevPAR index');

    const item = result.checklist.find((entry) => entry.key === `figure:${revpar?.key}`);
    expect(item).toMatchObject({ kind: 'FIGURE', state: 'OPEN', canWaive: true });
    // A waiver needs a reason.
    expect((await deal.call('POST', `${base()}/waivers`, 'lead', { itemKey: item?.key })).status).toBe(400);
    expect((await deal.call('POST', `${base()}/waivers`, 'lead', { itemKey: item?.key, reason: 'ok' })).status).toBe(400);
    // Re-running drafts nothing new.
    const count = findings.length;
    await run();
    expect(((await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as unknown[]).length).toBe(count);
  });

  it('a confirmed figure completes its item from its evidence link', async () => {
    const current = await view();
    const revenue = current.figures.find((figure) => figure.key === 'basis:revenue');
    expect(revenue).toMatchObject({ kind: 'VALUATION_BASIS', status: 'CONFIRMED' });
    const item = current.checklist.find((entry) => entry.key === 'figure:basis:revenue');
    expect(item).toMatchObject({ state: 'CONFIRMED', canWaive: false, waiver: null });
    expect(item?.evidence[0]).toMatchObject({ kind: 'IMPORT_ROWS' });
    expect(item?.evidence[0]?.evidenceItemIds.length).toBeGreaterThan(0);
  });

  it('hand-sourced figures stay unconfirmed claims until documentary evidence replaces them', async () => {
    let current = await view();
    const hand = current.figures.find((figure) => figure.key === `claim:${handClaimId}`);
    expect(hand).toMatchObject({ status: 'UNCONFIRMED', handSourced: true });
    expect(current.checklist.find((entry) => entry.key === `figure:claim:${handClaimId}`)?.state).toBe('OPEN');

    // Documentary evidence lands: a reviewer verifies the claim against imported rows.
    const evidence = current.figures.find((figure) => figure.key === 'basis:revenue')?.sources[0]?.evidenceItemIds[0];
    expect((await deal.call('PUT', `/v1/deals/${deal.dealId}/claims/${handClaimId}`, 'lead', { expectedVersion: 1, status: 'VERIFIED', rationale: 'Matches the operating history (synthetic)', evidenceItemIds: [evidence] })).status).toBe(200);
    // The register changed since the run: the run says it is stale until it is run again.
    expect((await view()).run?.stale).toBe(true);
    current = await run();
    expect(current.figures.find((figure) => figure.key === `claim:${handClaimId}`)).toMatchObject({ status: 'CONFIRMED', handSourced: true });
    expect(current.checklist.find((entry) => entry.key === `figure:claim:${handClaimId}`)?.state).toBe('CONFIRMED');
  });

  it('every waiver records who, when and why, and surfaces at the investment committee by name', async () => {
    const current = await view();
    const item = current.checklist.find((entry) => entry.kind === 'FIGURE' && entry.state === 'OPEN' && /RevPAR index/i.test(entry.title));
    const reason = 'Buyer accepts the STR figure and prices it in the bid (synthetic)';
    expect((await deal.call('POST', `${base()}/waivers`, 'reviewer', { itemKey: item?.key, reason })).status).toBe(403);
    const waived = await deal.call('POST', `${base()}/waivers`, 'lead', { itemKey: item?.key, reason });
    expect(waived.status, JSON.stringify(waived.body)).toBe(201);
    const after = (waived.body as unknown as View).checklist.find((entry) => entry.key === item?.key);
    expect(after).toMatchObject({ state: 'WAIVED', waiver: { reason, byName: expect.any(String), at: expect.any(String) } });
    expect((await deal.call('POST', `${base()}/waivers`, 'lead', { itemKey: item?.key, reason })).status).toBe(409);

    const ic = (await deal.call('GET', `/v1/deals/${deal.dealId}/ic`, 'lead')).body as { closingFlags: { kind: string; title: string; reason: string | null; byName: string | null }[] };
    expect(ic.closingFlags).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'WAIVED', title: item?.title, reason })]));
    expect(ic.closingFlags.some((flag) => flag.kind === 'UNCONFIRMED')).toBe(true);

    // Withdrawing reopens it; waiving again records a second waiver.
    expect((await deal.call('POST', `${base()}/waivers/withdraw`, 'lead', { itemKey: item?.key })).status).toBe(200);
    expect((await view()).checklist.find((entry) => entry.key === item?.key)?.state).toBe('OPEN');
    expect((await deal.call('POST', `${base()}/waivers`, 'lead', { itemKey: item?.key, reason })).status).toBe(201);
    const audit = await deal.ownerQuery(`SELECT action FROM audit_events WHERE deal_id = $1 AND action IN ('confirmation.run', 'closing.item_waived', 'closing.waiver_withdrawn')`, [deal.dealId]);
    expect(new Set(audit.rows.map((row) => row['action']))).toEqual(new Set(['confirmation.run', 'closing.item_waived', 'closing.waiver_withdrawn']));
  });

  it('the buyer’s close waits on open items; the seller sees only joint closing items, never results or waivers', async () => {
    // A joint closing condition, added on Closing: both sides see it there.
    expect((await deal.call('POST', `/v1/deals/${deal.dealId}/closing-items`, 'lead', { kind: 'CONDITION', title: 'Landlord estoppel delivered (synthetic)', ownerSide: 'SELLER' })).status).toBe(201);
    const confirmation = await view();
    expect(confirmation.checklist.find((entry) => entry.kind === 'JOINT')).toMatchObject({ title: 'Landlord estoppel delivered (synthetic)', canWaive: false });
    const open = confirmation.checklist.filter((entry) => entry.kind !== 'JOINT' && entry.state === 'OPEN');
    expect(open.length).toBeGreaterThan(0);

    const buyerClose = (await deal.call('GET', `/v1/deals/${deal.dealId}/close`, 'lead')).body as { missing: string[]; items: { title: string }[] };
    expect(buyerClose.missing).toEqual(expect.arrayContaining(open.map((entry) => `Confirm before close, or waive: ${entry.title}.`)));

    // The wall: the seller's close view names the joint item, and nothing of the buyer's verification.
    const sellerClose = await deal.call('GET', `/v1/deals/${deal.dealId}/close`, 'target_contributor');
    expect(sellerClose.status).toBe(200);
    const body = sellerClose.body as { missing: string[]; items: { title: string }[] };
    expect(body.items.map((entry) => entry.title)).toContain('Landlord estoppel delivered (synthetic)');
    const text = JSON.stringify(sellerClose.body);
    for (const forbidden of ['Confirm before close', 'waive', 'Buyer accepts the STR figure', 'RevPAR', 'INCONSISTENT', 'CONFIRMED', 'Hand-sourced', 'confirmation']) expect(text).not.toContain(forbidden);

    for (const [method, url, payload] of [
      ['GET', base(), undefined],
      ['POST', `${base()}/run`, undefined],
      ['POST', `${base()}/waivers`, { itemKey: 'figure:basis:revenue', reason: 'The seller cannot waive (synthetic)' }],
      ['POST', `${base()}/waivers/withdraw`, { itemKey: 'figure:basis:revenue' }],
    ] as const) {
      expect((await deal.call(method, url, 'target_contributor', payload)).status, `${method} ${url}`).toBe(403);
      expect([403, 404]).toContain((await deal.call(method, url, 'other', payload)).status);
    }
    const rows = await deal.ownerQuery(`SELECT count(*)::int AS n FROM closing_waivers WHERE deal_id = $1`, [deal.dealId]);
    expect(rows.rows[0]?.['n']).toBe(3);
  });
});
