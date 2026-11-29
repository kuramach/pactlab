import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startAcceptanceDeal, type AcceptanceDeal } from '../packs/acceptance-kit';

type Source = { kind: string; label: string; documentId: string | null; pageNumber: number | null; evidenceItemIds: string[] };
type Figure = { key: string; label: string; value: string; unit: string; support: 'EVIDENCE' | 'CLAIM'; note: string; sources: Source[]; restsOn: string[] };
type Move = { key: string; buys: string; concession: Figure; price: Figure; terms: { lever: string; value: string | null }[] };
type Item = { key: string; section: string; text: string; anchor: string | null; support: 'EVIDENCE' | 'CLAIM'; sources: Source[]; citationRemoved: boolean };
type View = {
  run: { id: string; stale: boolean; derivedFrom: { runId: string }[] } | null;
  unavailable: string | null;
  posture: { posture: string } | null;
  guidance: { top: Figure; floor: Figure; midpoint: Figure; recommended: Figure; inputs: Figure[]; pushback: { findingId: string; title: string; exposure: Figure | null; response: { kind: string; sources: Source[] } }[] } | null;
  moves: Move[];
  position: { version: number; posture: string; moveKey: string; guidanceRunId: string; terms: { lever: string; value: string | null; currency: string | null }[]; bridge: { kind: string; amount: { amount: string } }[] } | null;
  pack: { version: number; items: Item[] } | null;
  canEdit: boolean;
};

async function pdfText(bytes: Buffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n += 1) pages.push((await (await doc.getPage(n)).getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join(' '));
  return pages.join('\n');
}

/** Every figure resolves to a citation, or rests on figures that do, or is labelled a claim. */
function traced(figure: Figure, all: readonly Figure[]): boolean {
  if (figure.support === 'CLAIM') return true;
  if (figure.sources.length > 0) return figure.sources.every((source) => (source.kind === 'DOCUMENT_PAGE' ? source.documentId !== null && source.pageNumber !== null : source.label.length > 0));
  return figure.restsOn.length > 0 && figure.restsOn.every((key) => all.some((entry) => entry.key === key && entry.support === 'EVIDENCE'));
}

/**
 * T-196 acceptance on a seller-led Multifamily pact (pactlab-demo-data/multifamily/USD): the seller holds
 * the pact, runs their own valuation, and gets price guidance whose every figure resolves to a citation or
 * a claim label; sets sell fast, picks a move and gets the proposed term stamped with the posture; drafts,
 * edits and exports the justification pack with citations intact and claims labelled. A bidder (the buyer
 * side), the seller's contributor and another tenant see none of it.
 */
describe('seller success: price guidance, the justification pack and sell fast (T-196)', { timeout: 180_000 }, () => {
  let deal: AcceptanceDeal;
  const base = () => `/v1/deals/${deal.dealId}/seller`;
  const view = async (who = 'lead') => {
    const response = await deal.call('GET', base(), who);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body as unknown as View;
  };
  const scenarios = () => `/v1/deals/${deal.dealId}/valuation/scenarios`;
  let downsideId = '';

  beforeAll(async () => {
    deal = await startAcceptanceDeal('MULTIFAMILY', 'USD', { initiatedBy: 'SELLER' });
    expect((await deal.call('POST', `/v1/deals/${deal.dealId}/bids`, 'lead', { firmName: 'Harbor Capital (synthetic)' })).status).toBeLessThan(300);
    const bid = await deal.ownerQuery(`SELECT id FROM bids WHERE deal_id = $1 LIMIT 1`, [deal.dealId]);
    await deal.addPerson('bidder', 'BIDDER', { bidId: bid.rows[0]?.['id'] as string });
    expect((await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead')).status).toBe(200);
    const all = (await deal.call('GET', `/v1/deals/${deal.dealId}/findings?limit=100`, 'lead')).body['items'] as { id: string; title: string; version: number }[];
    const maintenance = all.find((finding) => finding.title === 'Deferred maintenance above the capital plan');
    const upside = all.find((finding) => finding.title === 'Loss-to-lease (upside, not price)');
    // The seller reviews their own findings as a buyer's diligence would read them.
    for (const finding of [maintenance, upside]) {
      expect((await deal.call('POST', `/v1/deals/${deal.dealId}/findings/${finding?.id}/reviews`, 'lead', { expectedVersion: 1, decision: 'SUBMITTED', rationale: 'Checked against the extracts' })).status).toBe(201);
      expect((await deal.call('POST', `/v1/deals/${deal.dealId}/findings/${finding?.id}/reviews`, 'reviewer', { expectedVersion: 2, decision: 'ACCEPTED', rationale: 'Confirmed from the inspections and rent roll' })).status).toBe(201);
    }
    const metrics = (await deal.call('GET', `/v1/deals/${deal.dealId}/metrics/pack`, 'lead')).body['metrics'] as { key: string; value: string }[];
    const noi = metrics.find((metric) => metric.key === 't12_noi')?.value ?? '0';
    for (const [name, capRate, links] of [
      ['Base: T-12 NOI at 5.5%', '0.055', []],
      ['Downside: T-12 NOI at 6.0%', '0.06', [{ findingId: maintenance?.id, point: 'HIGH' }]],
    ] as const) {
      const created = await deal.call('POST', scenarios(), 'lead', { name, values: { assumptions: { method: 'NOI_CAP_RATE', noi, capRate }, bridge: { cash: '0', debt: '0', debtLikeItems: '0', workingCapitalAdjustment: '0' }, findingLinks: links } });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const id = (created.body['scenario'] as { id: string }).id;
      if (capRate === '0.06') downsideId = id;
      expect((await deal.call('POST', `${scenarios()}/${id}/runs`, 'lead', { expectedVersion: 1 })).status).toBe(201);
    }
  }, 300_000);
  afterAll(async () => deal?.close());

  it('gives price guidance whose every figure resolves to a citation or a claim label, stamped with the runs it derives from', async () => {
    expect(await view()).toMatchObject({ run: null, unavailable: 'NOT_RUN', guidance: null, canEdit: true });
    const response = await deal.call('POST', `${base()}/guidance/run`, 'lead');
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    const result = response.body as unknown as View;
    const guidance = result.guidance;
    expect(guidance).not.toBeNull();
    expect(result.run).toMatchObject({ stale: false });
    expect(result.run?.derivedFrom).toHaveLength(2);
    const all = [...(guidance?.inputs ?? []), guidance!.top, guidance!.floor, guidance!.midpoint, guidance!.recommended, ...(guidance?.pushback.flatMap((point) => (point.exposure ? [point.exposure] : [])) ?? [])];
    for (const figure of all) expect(traced(figure, all), `${figure.key}: ${JSON.stringify(figure)}`).toBe(true);
    // The NOI resolves to the imported T-12; the cap rates are the seller's own claims.
    const noi = guidance?.inputs.filter((figure) => figure.key.endsWith(':noi')) ?? [];
    expect(noi.length).toBe(2);
    for (const figure of noi) expect(figure).toMatchObject({ support: 'EVIDENCE' });
    expect(noi[0]?.sources[0]?.label).toMatch(/T-12.*t12\.csv, data rows \d+–\d+/);
    for (const figure of guidance?.inputs.filter((entry) => entry.key.endsWith(':capRate')) ?? []) expect(figure).toMatchObject({ support: 'CLAIM', sources: [] });
    // The top is the higher equity value, before pushback; the floor has the accepted drag priced in.
    expect(Number(guidance?.top.value)).toBeGreaterThan(Number(guidance?.floor.value));
    expect(guidance?.top.support).toBe('CLAIM');
    expect(guidance?.top.note).toMatch(/Capitalization rate/);
    // The likely pushback, from the seller's own findings, each paired with the seller's answer.
    const maintenance = guidance?.pushback.find((point) => point.title === 'Deferred maintenance above the capital plan');
    expect(maintenance?.exposure).toMatchObject({ support: 'EVIDENCE' });
    expect(maintenance?.exposure?.sources.some((source) => source.kind === 'DOCUMENT_PAGE' && source.pageNumber === 2)).toBe(true);
    expect(maintenance?.response).toMatchObject({ kind: 'COUNTER_EVIDENCE' });
    // Maximize price (no posture yet) asks the top.
    expect(guidance?.recommended.value).toBe(guidance?.top.value);
  });

  it('refreshes only when the seller re-runs it: a new valuation run marks it stale and leaves it as it was', async () => {
    const before = await view();
    const scenario = (await deal.call('GET', `${scenarios()}/${downsideId}`, 'lead')).body['scenario'] as { version: number };
    expect((await deal.call('POST', `${scenarios()}/${downsideId}/runs`, 'lead', { expectedVersion: scenario.version })).status).toBe(201);
    const after = await view();
    expect(after.run).toMatchObject({ id: before.run?.id, stale: true });
    expect(after.guidance?.top.value).toBe(before.guidance?.top.value);
    const rerun = (await deal.call('POST', `${base()}/guidance/run`, 'lead')).body as unknown as View;
    expect(rerun.run?.id).not.toBe(before.run?.id);
    expect(rerun.run?.stale).toBe(false);
  });

  it('under sell fast, offers explicit moves; the chosen move becomes the proposed term, stamped with its posture', async () => {
    expect((await deal.call('POST', `${base()}/position`, 'lead', { moveKey: 'SHORT_EXCLUSIVITY' })).status).toBe(422);
    const balanced = (await deal.call('PUT', `${base()}/posture`, 'lead', { posture: 'BALANCED' })).body as unknown as View;
    expect(balanced.moves).toEqual([]);
    expect(balanced.guidance?.recommended.value).toBe(balanced.guidance?.midpoint.value);
    const fast = (await deal.call('PUT', `${base()}/posture`, 'lead', { posture: 'SELL_FAST' })).body as unknown as View;
    expect(fast.moves.map((move) => move.key)).toEqual(expect.arrayContaining(['WIDEN_POOL', 'SHORT_EXCLUSIVITY']));
    for (const move of fast.moves) {
      expect(move.buys.length).toBeGreaterThan(10);
      expect(Number(move.concession.value)).toBeGreaterThan(0);
      expect(Number(move.price.value)).toBeCloseTo(Number(fast.guidance?.top.value) - Number(move.concession.value), 2);
    }
    const chosen = await deal.call('POST', `${base()}/position`, 'lead', { moveKey: 'SHORT_EXCLUSIVITY' });
    expect(chosen.status, JSON.stringify(chosen.body)).toBe(201);
    const position = (chosen.body as unknown as View).position;
    const move = fast.moves.find((entry) => entry.key === 'SHORT_EXCLUSIVITY');
    expect(position).toMatchObject({ version: 1, posture: 'SELL_FAST', moveKey: 'SHORT_EXCLUSIVITY', guidanceRunId: fast.run?.id });
    expect(position?.terms).toEqual([
      { lever: 'ASKING_PRICE', value: move?.price.value, currency: 'USD', note: 'Concede for a short exclusivity.' },
      { lever: 'EXCLUSIVITY_DAYS', value: '30', currency: null, note: 'Exclusivity limited to 30 days.' },
    ]);
    // Through the valuation bridge: the concession is a line, and the price is what the bridge comes to.
    expect(position?.bridge.find((line) => line.kind === 'FINDING_ADJUSTMENT')?.amount.amount).toBe(`-${move?.concession.value}`);
    expect(position?.bridge.find((line) => line.kind === 'EQUITY_PURCHASE_PRICE')?.amount.amount).toBe(move?.price.value);
    expect((chosen.body as unknown as View).guidance?.recommended.value).toBe(move?.price.value);
  });

  it('drafts the justification pack: every claim cited to its source, or labelled a claim; edits keep or visibly lose the citation', async () => {
    const drafted = await deal.call('POST', `${base()}/pack`, 'lead');
    expect(drafted.status, JSON.stringify(drafted.body)).toBe(201);
    const pack = (drafted.body as unknown as View).pack;
    expect(pack?.version).toBe(1);
    const items = pack?.items ?? [];
    expect(items.some((item) => item.section === 'HEADLINE' && item.key === 'headline:ask')).toBe(true);
    expect(items.some((item) => item.section === 'GROWTH' && item.support === 'EVIDENCE')).toBe(true);
    expect(items.some((item) => item.section === 'STRENGTH' && /Loss-to-lease/.test(item.text) && item.support === 'EVIDENCE')).toBe(true);
    for (const item of items) expect(item.support === 'CLAIM' || item.sources.length > 0, JSON.stringify(item)).toBe(true);
    // The pack never says how the seller got to the ask.
    expect(JSON.stringify(items)).not.toMatch(/sell fast|exclusivity|concession|SELL_FAST/i);

    const noi = items.find((item) => item.support === 'EVIDENCE' && item.key.endsWith(':noi'));
    const growth = items.find((item) => item.section === 'GROWTH');
    expect(noi?.anchor).toBeTruthy();
    const edited = await deal.call('PUT', `${base()}/pack`, 'lead', {
      expectedVersion: 1,
      items: [
        { key: noi?.key, text: `Stabilised net operating income of ${noi?.anchor} over the trailing twelve months.` },
        { key: growth?.key, text: 'Revenue has grown strongly every year.' },
      ],
      added: [{ section: 'STRENGTH', text: 'A long-tenured on-site team (synthetic).' }],
    });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    const next = (edited.body as unknown as View).pack;
    expect(next?.version).toBe(2);
    expect(next?.items.find((item) => item.key === noi?.key)).toMatchObject({ support: 'EVIDENCE', citationRemoved: false });
    expect(next?.items.find((item) => item.key === growth?.key)).toMatchObject({ support: 'CLAIM', citationRemoved: true, sources: [] });
    expect(next?.items.find((item) => /on-site team/.test(item.text))).toMatchObject({ support: 'CLAIM', citationRemoved: false });
    // A stale version is refused.
    expect((await deal.call('PUT', `${base()}/pack`, 'lead', { expectedVersion: 1, items: [] })).status).toBe(409);
  });

  it('exports the pack as a PDF with citations intact and claims labelled', async () => {
    const response = await deal.app.inject({ method: 'GET', url: `${base()}/pack/export`, headers: { authorization: deal.bearer('lead') } });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(200);
    expect(response.headers['content-type']).toMatch(/application\/pdf/);
    const text = (await pdfText(response.rawPayload)).replace(/\s+/g, ' ');
    expect(text).toMatch(/Justification pack/);
    expect(text).toMatch(/Source: .*T-12/);
    expect(text).toMatch(/t12\.csv, data rows \d+–\d+/);
    expect(text).toMatch(/Claim: its citation was removed when this text was edited/);
    expect(text).toMatch(/Claim: the seller.s assertion, not documentary evidence/);
    expect(text).not.toMatch(/sell fast|SELL_FAST/i);
  });

  it('is seller-confidential: a bidder, the contributor and another tenant reach none of it', async () => {
    for (const [method, url, payload] of [
      ['GET', base(), undefined],
      ['POST', `${base()}/guidance/run`, undefined],
      ['PUT', `${base()}/posture`, { posture: 'MAXIMIZE_PRICE' }],
      ['POST', `${base()}/position`, { moveKey: 'WIDEN_POOL' }],
      ['POST', `${base()}/pack`, undefined],
      ['GET', `${base()}/pack/export`, undefined],
    ] as const) {
      for (const who of ['bidder', 'target_contributor']) expect((await deal.call(method, url, who, payload)).status, `${who} ${method} ${url}`).toBe(403);
      expect((await deal.call(method, url, 'other', payload)).status, `other ${method} ${url}`).toBe(404);
    }
    // What a bidder does read carries none of it.
    const seller = await view();
    const price = seller.position?.terms[0]?.value ?? '';
    for (const url of [`/v1/deals/${deal.dealId}/my-bid`, `/v1/deals/${deal.dealId}`]) {
      const read = await deal.call('GET', url, 'bidder');
      const body = JSON.stringify(read.body ?? {});
      expect(body).not.toMatch(/SELL_FAST|sellFast|guidance|justification/i);
      if (price) expect(body).not.toContain(price);
    }
    const audit = await deal.ownerQuery(`SELECT action, outcome FROM audit_events WHERE deal_id = $1 AND action LIKE 'seller.%'`, [deal.dealId]);
    expect(audit.rows.some((row) => row['action'] === 'seller.position_proposed' && row['outcome'] === 'SUCCEEDED')).toBe(true);
    expect(audit.rows.some((row) => row['outcome'] === 'DENIED')).toBe(true);
  });
});
