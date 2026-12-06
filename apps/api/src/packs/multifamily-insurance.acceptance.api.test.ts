import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCEPTANCE_CURRENCIES, pdfOf, startAcceptanceDeal, type AcceptanceDeal, type Body } from './acceptance-kit';
import { readFileSync } from 'node:fs';

type Finding = { title: string; direction: number | null; description: string; evidence: { evidenceItemId: string | null }[] };

describe.each(ACCEPTANCE_CURRENCIES)('multifamily insurance lens acceptance (%s)', { timeout: 180_000 }, (currency) => {
  let deal: AcceptanceDeal;
  beforeAll(async () => {
    deal = await startAcceptanceDeal('MULTIFAMILY', currency);
    const pnl = readFileSync(`${deal.folder}/pnl.csv`, 'utf8');
    const uploaded = await deal.upload(`/v1/deals/${deal.dealId}/uploads?target=FINANCIAL_PNL&system=pactlab_standard&fileName=pnl.csv`, 'lead', pnl);
    expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(201);
    const accounts = pnl.trim().split('\n').slice(1).map((line) => line.startsWith('"') ? line.slice(1, line.indexOf('"', 1)) : line.split(',')[0] ?? '');
    const mapping = { ...(uploaded.body['suggestedMapping'] as Body), lineKinds: Object.fromEntries(accounts.map((account) => [account, /revenue/i.test(account) ? 'REVENUE' : 'OPEX'])) };
    const imported = await deal.call('POST', `/v1/deals/${deal.dealId}/uploads/${uploaded.body['id'] as string}/import`, 'lead', { mapping });
    expect(imported.status, JSON.stringify(imported.body)).toBe(200);
  }, 180_000);
  afterAll(async () => deal?.close());

  it('is silent when off, then exposes the missing-quote gap and the stale premium against a bound renewal', async () => {
    const lensUrl = `/v1/deals/${deal.dealId}/lenses`;
    const lensId = 'multifamily.insurance-repricing';
    const before = await deal.call('GET', lensUrl, 'lead');
    expect(before.status).toBe(200);
    expect((before.body['lenses'] as { lens: { id: string }; enabled: boolean }[]).find((item) => item.lens.id === lensId)?.enabled).toBe(false);
    await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    const offFindings = (await deal.call('GET', `/v1/deals/${deal.dealId}/findings`, 'lead')).body['items'] as Finding[];
    expect(offFindings.some((finding) => finding.title.includes('insurance'))).toBe(false);

    const insuranceLine = readFileSync(`${deal.folder}/pnl.csv`, 'utf8').split(/\r?\n/).find((line) => /^Insurance,/i.test(line));
    expect(insuranceLine).toBeTruthy();
    const inPlace = insuranceLine?.split(',').at(-1)?.trim() ?? '0';
    const quotePremium = (Number(inPlace) * 1.4).toFixed(2);
    const proFormaPremium = (Number(inPlace) * 0.6).toFixed(2);
    const shown = (value: string) => Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const enabled = await deal.call('PUT', `${lensUrl}/${lensId}`, 'lead', { enabled: true, reason: 'Renewal pricing is a material underwriting assumption for this synthetic deal.' });
    expect(enabled.status, JSON.stringify(enabled.body)).toBe(200);
    const selection = await deal.call('GET', lensUrl, 'lead');
    expect((selection.body['lenses'] as { lens: { id: string }; enabled: boolean }[]).find((item) => item.lens.id === lensId)?.enabled).toBe(true);
    const assumption = await deal.call('POST', `/v1/deals/${deal.dealId}/documents`, 'lead', {
      fileName: 'buyer-insurance-underwriting.pdf', contentType: 'application/pdf', dataClass: 'FINANCIAL',
      contentBase64: pdfOf(`Annual insurance assumption: ${currency} ${proFormaPremium} (declining).`).toString('base64'),
    });
    expect(assumption.status, JSON.stringify(assumption.body)).toBe(201);
    const gapRun = await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    const gapFindings = (await deal.call('GET', `/v1/deals/${deal.dealId}/findings`, 'lead')).body['items'] as Finding[];
    expect(gapFindings.find((finding) => finding.title === 'Insurance renewal quote not evidenced'), JSON.stringify({ run: gapRun.body, titles: gapFindings.map((finding) => finding.title) })).toMatchObject({ direction: 0 });
    expect(gapFindings.some((finding) => finding.title === 'Pro forma insurance assumption below quote')).toBe(false);

    const csv = [
      'quote_status,total_premium,property_premium,liability_premium,deductible,insured_value,named_storm_deductible,policy_term',
      `BOUND,${quotePremium},${(Number(quotePremium) * 0.8).toFixed(2)},${(Number(quotePremium) * 0.2).toFixed(2)},25000.00,10000000.00,0.00,2027-01-01 to 2027-12-31`,
    ].join('\n');
    const uploaded = await deal.upload(`/v1/deals/${deal.dealId}/uploads?target=MULTIFAMILY_INSURANCE_QUOTE&system=pactlab_standard&fileName=insurance-quote.csv`, 'lead', csv);
    expect(uploaded.status, JSON.stringify(uploaded.body)).toBe(201);
    const imported = await deal.call('POST', `/v1/deals/${deal.dealId}/uploads/${uploaded.body['id'] as string}/import`, 'lead', { mapping: uploaded.body['suggestedMapping'] as Body });
    expect(imported.status, JSON.stringify(imported.body)).toBe(200);

    await deal.call('POST', `/v1/deals/${deal.dealId}/findings/pack-rules/run`, 'lead');
    const results = (await deal.call('GET', `/v1/deals/${deal.dealId}/findings`, 'lead')).body['items'] as Finding[];
    const stale = results.find((finding) => finding.title === 'T-12 insurance premium below quote');
    const declining = results.find((finding) => finding.title === 'Pro forma insurance assumption below quote');
    expect(stale).toMatchObject({ direction: -1 });
    expect(stale?.description).toContain(shown(inPlace));
    expect(stale?.description).toContain(shown(quotePremium));
    expect(stale?.description).toContain('per door');
    expect(stale?.evidence.filter((link) => link.evidenceItemId).length).toBeGreaterThan(0);
    expect(declining).toMatchObject({ direction: -1 });
    expect(declining?.description).toContain(shown(proFormaPremium));
    expect(declining?.description).toContain(shown(quotePremium));
    expect(declining?.evidence.filter((link) => link.evidenceItemId).length).toBeGreaterThan(0);
  });
});
