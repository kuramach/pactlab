import { describe, expect, it } from 'vitest';
import type { PackRuleEvidence, PackRulePage } from '../rule-types';
import {
  licenceTerms,
  PHARMA_PLATFORM_COMPUTE,
  PHARMA_PLATFORM_DATA_RIGHTS,
  PHARMA_PLATFORM_KEY_PEOPLE,
  PHARMA_PLATFORM_MODEL_LICENCE,
  PHARMA_PLATFORM_PARTNER_CONCENTRATION,
  PHARMA_PLATFORM_PROVENANCE,
  PHARMA_PLATFORM_VALIDATION,
  platformMetrics,
} from './platform';
import { pharmaMetrics } from './metrics';

const row = (id: string, evidenceType: string, canonical: Record<string, string>): PackRuleEvidence => ({ id, evidenceType, sourceRecordId: id, canonical });
const dataset = (id: string, fields: Record<string, string>) => row(id, 'pharma.dataset', { dataset_id: id, name: `${id} data`, kind: 'assay_results', source: 'in_house', owner: 'Co (synthetic)', licence: 'Proprietary', commercial_use: 'yes', ...fields });
const model = (id: string, fields: Record<string, string>) => row(id, 'pharma.model', { model_id: id, name: `${id}-net`, purpose: 'generative design', commercial: 'yes', weights: 'in_house', owner: 'Co (synthetic)', ...fields });
const page = (documentId: string, text: string, pageNumber = 1): PackRulePage => ({ documentId, pageNumber, text });
const activity = (key: string, month: string, commits: number) => row(`${key}:${month}`, 'code.contributor_activity', { contributorKey: key, month, commits: String(commits), lookbackMonths: '24' });

describe('pharma AI-platform module rules (T-199)', () => {
  it('data rights: a non-commercial or unclear dataset feeding a commercial model, a partner agreement that restricts use, human data without consent', () => {
    const evidence = [
      dataset('DS-01', { licence: 'CC-BY-NC-4.0', commercial_use: 'no' }),
      dataset('DS-02', { commercial_use: '' }),
      dataset('DS-03', { source: 'partner', name: 'Orrin screening data' }),
      dataset('DS-04', { human_subjects: 'yes', consent_basis: '' }),
      dataset('DS-05', { licence: 'CC-BY-NC-4.0', commercial_use: 'no' }),
      model('M-01', { training_datasets: 'DS-01; DS-02; Orrin screening data' }),
      model('M-02', { commercial: 'no', training_datasets: 'DS-05' }),
    ];
    const pages = [page('agreement', 'Data agreement (synthetic). The Orrin screening data may be used solely for internal research purposes.')];
    const found = PHARMA_PLATFORM_DATA_RIGHTS.detect({ evidence, pages });
    expect(found.map((proposal) => [proposal.key, proposal.direction])).toEqual([
      ['DS-01:non-commercial', -1],
      ['DS-02:unclear', 0],
      ['DS-03:agreement-restricts', -1],
      ['DS-04:no-consent', 0],
    ]);
    expect(found[0]?.evidenceIds).toEqual(['DS-01', 'M-01']);
    expect(found[0]?.pricedRisk).toBeNull();
    expect(found[2]?.quotes?.[0]?.quote).toBe('The Orrin screening data may be used solely for internal research purposes.');
    // A research-only model fed by the same licence drafts nothing; a consent basis on file clears the consent gap.
    expect(PHARMA_PLATFORM_DATA_RIGHTS.detect({ evidence: [dataset('DS-05', { licence: 'CC-BY-NC-4.0' }), model('M-02', { commercial: 'no', training_datasets: 'DS-05' }), dataset('DS-06', { human_subjects: 'yes', consent_basis: 'Broad consent (IRB-1)' })], pages })).toEqual([]);
  });

  it('a register never verifies itself: the paged extracts PDF is not read as an agreement', () => {
    const evidence = [dataset('DS-03', { source: 'partner', name: 'Orrin screening data' })];
    const extracts = [page('x', 'Co — data-room extracts (synthetic demo data). DS-03 | Orrin screening data | solely for research')];
    expect(PHARMA_PLATFORM_DATA_RIGHTS.detect({ evidence, pages: extracts })).toEqual([]);
  });

  it('provenance: a dataset with no source or owner, a model with no owner', () => {
    const found = PHARMA_PLATFORM_PROVENANCE.detect({ evidence: [dataset('DS-01', { source: '', owner: '' }), dataset('DS-02', {}), model('M-01', { owner: '' })], pages: [] });
    expect(found.map((proposal) => proposal.key)).toEqual(['dataset:DS-01:provenance', 'model:M-01:provenance']);
    expect(found[0]?.description).toContain('no source or owner');
  });

  it('validation: no lab evidence is unverified, a lab rate under half the claim is contradicted, a supported claim drafts nothing', () => {
    const evidence = [
      model('M-01', { claim: 'A 32% hit rate', claimed_hit_rate: '0.32', lab_tested: '50', lab_confirmed: '4', lab_evidence: 'ASSAY-1; ASSAY-2' }),
      model('M-02', { claimed_hit_rate: '0.20', lab_tested: '40', lab_confirmed: '9', lab_evidence: 'ASSAY-3' }),
      model('M-03', { name: 'TargetRank' }),
      row('PX-510', 'pharma.programme', { programme: 'PX-510', discovered_by: 'M-03' }),
    ];
    const pages = [page('deck', 'Overview (synthetic). M-01-net, our generative model, achieves a 32% hit rate on novel binders.')];
    const found = PHARMA_PLATFORM_VALIDATION.detect({ evidence, pages });
    expect(found.map((proposal) => [proposal.key, proposal.direction, proposal.claim?.status])).toEqual([
      ['M-01:validation:short', -1, 'CONTRADICTED'],
      ['M-03:validation:unverified', 0, 'UNVERIFIED'],
    ]);
    expect(found[0]?.description).toContain('The lab confirmed 4 of 50 tested (8.0%; ASSAY-1, ASSAY-2), under 50.0% of the claimed rate.');
    expect(found[0]?.quotes?.[0]?.quote).toBe('M-01-net, our generative model, achieves a 32% hit rate on novel binders.');
    expect(found[1]?.evidenceIds).toEqual(['M-03', 'PX-510']);
    // A document's hit rate stands in when the register states none.
    const fromDocument = PHARMA_PLATFORM_VALIDATION.detect({ evidence: [model('M-01', { lab_tested: '50', lab_confirmed: '4', lab_evidence: 'ASSAY-1' })], pages });
    expect(fromDocument[0]?.key).toBe('M-01:validation:short');
  });

  it('third-party licences are read from the recorded text, never the model name, and need their source', () => {
    expect(licenceTerms('Apache-2.0')).toBe('PERMISSIVE');
    expect(licenceTerms('MIT')).toBe('PERMISSIVE');
    expect(licenceTerms('CC-BY-NC-4.0')).toBe('NON_COMMERCIAL');
    expect(licenceTerms('CC-BY-4.0')).toBe('ATTRIBUTION');
    expect(licenceTerms('GPL-3.0')).toBe('SHARE_ALIKE');
    expect(licenceTerms('CC-BY-SA-4.0')).toBe('SHARE_ALIKE');
    expect(licenceTerms('Custom vendor terms')).toBe('UNRECOGNISED');
    expect(licenceTerms('')).toBe('NOT_RECORDED');
    const third = (id: string, weights_licence: string, licence_source = 'https://example.test/LICENSE') => model(id, { weights: 'third_party', weights_licence, licence_source, name: 'Apache-Fold' });
    const found = PHARMA_PLATFORM_MODEL_LICENCE.detect({
      evidence: [third('M-01', 'CC-BY-NC-4.0'), third('M-02', 'Apache-2.0'), third('M-03', 'Apache-2.0', ''), third('M-04', ''), third('M-05', 'CC-BY-4.0'), model('M-06', { weights_licence: 'CC-BY-NC-4.0' })],
      pages: [],
    });
    // M-02's name says nothing about its licence: only the recorded text and source count. In-house M-06 is not a third-party check.
    expect(found.map((proposal) => [proposal.key, proposal.direction, proposal.severity])).toEqual([
      ['M-01:licence:non_commercial', -1, 'HIGH'],
      ['M-03:licence:unsourced', 0, 'LOW'],
      ['M-04:licence:not_recorded', 0, 'MEDIUM'],
      ['M-05:licence:attribution', 0, 'LOW'],
    ]);
  });

  it('key people: the code and the models drafted apart; the lead joined with the R&D roster; waits for documents; retention on file clears the lead', () => {
    const evidence = [
      activity('aaaa1111', '2026-01', 30),
      activity('aaaa1111', '2026-02', 30),
      activity('bbbb2222', '2026-01', 10),
      activity('cccc3333', '2026-02', 10),
      model('M-01', { lead_ref: 'ML-01' }),
      model('M-02', { lead_ref: 'ML-01' }),
      model('M-03', { lead_ref: 'ML-02' }),
      row('ML-01', 'pharma.scientist', { scientist_ref: 'ML-01', programmes_led: '0', patent_families: '1' }),
    ];
    const pages = [page('doc', 'Board pack (synthetic). Nothing about people.')];
    expect(PHARMA_PLATFORM_KEY_PEOPLE.detect({ evidence, pages: [] })).toEqual([]);
    const [code, models, ...rest] = PHARMA_PLATFORM_KEY_PEOPLE.detect({ evidence, pages });
    expect(rest).toEqual([]);
    expect(code?.key).toBe('platform:code-concentration');
    expect(code?.description).toMatch(/^One contributor \(pseudonymous key aaaa1111\) wrote 75\.0% of the 80 commits in the connected repositories \(3 contributors, the last 24 months\)\./);
    expect(code?.evidenceIds).toEqual(['aaaa1111:2026-01', 'aaaa1111:2026-02', 'bbbb2222:2026-01']);
    expect(models?.key).toBe('ML-01:model-lead');
    expect(models?.description).toContain('ML-01 leads 2 of the 3 models');
    expect(models?.description).toContain('The R&D roster lists ML-01 too: 0 programmes led, 1 patent families as inventor.');
    expect(models?.evidenceIds).toEqual(['M-01', 'M-02', 'ML-01']);
    // No names ever: only pseudonymous keys and references reach the descriptions.
    for (const proposal of [code, models]) expect(proposal?.description).not.toMatch(/@|\(synthetic\)/);
    // Each part on its own key: the code alone still drafts the code part, and the models alone the model part.
    expect(PHARMA_PLATFORM_KEY_PEOPLE.detect({ evidence: evidence.filter((item) => item.evidenceType === 'code.contributor_activity'), pages }).map((proposal) => proposal.key)).toEqual(['platform:code-concentration']);
    // The lead retained and the code spread out: nothing to draft.
    const spread = [activity('a', '2026-01', 20), activity('b', '2026-01', 20), activity('c', '2026-01', 20), ...evidence.filter((item) => item.evidenceType !== 'code.contributor_activity')];
    expect(PHARMA_PLATFORM_KEY_PEOPLE.detect({ evidence: spread, pages: [page('r', 'Letter (synthetic). ML-01 has signed a retention agreement to 2029.')] })).toEqual([]);
  });

  it('compute credits ending inside the hold draft; past the hold they do not', () => {
    const pages = [page('ic', 'Investment case (synthetic). The target closing date is 30 September 2026. The buyer\'s investment case assumes a hold period of 5 years.'), page('cloud', 'Cloud agreement (synthetic). The GPU compute credits expire on 30 June 2028.')];
    const [found] = PHARMA_PLATFORM_COMPUTE.detect({ evidence: [], pages });
    expect(found).toMatchObject({ key: 'compute:2028-06-30', direction: -1, pricedRisk: null });
    expect(PHARMA_PLATFORM_COMPUTE.detect({ evidence: [], pages: [pages[0] as PackRulePage, page('cloud', 'Cloud agreement (synthetic). The committed compute discount runs until 31 December 2032.')] })).toEqual([]);
  });

  it('platform partner concentration reads the collaboration lines only, through the shared concentration rule', () => {
    const line = (id: string, name: string, amount: string) => row(id, 'billing.invoice_line', { customer_name: name, amount, currency: 'USD', period_start: '2026-09-01' });
    const evidence = [line('a', 'Orrin — platform collaboration (synthetic)', '90'), line('b', 'Veldt — platform collaboration (synthetic)', '10'), line('c', 'Aldermoor — royalties on Product A (synthetic)', '900')];
    const [found] = PHARMA_PLATFORM_PARTNER_CONCENTRATION.detect({ evidence, pages: [] });
    expect(found?.description).toMatch(/^Orrin is 90\.0% of September 2026 revenue/);
    expect(found?.evidenceIds).toEqual(['a']);
    expect(PHARMA_PLATFORM_PARTNER_CONCENTRATION.detect({ evidence: [line('a', 'Orrin — platform collaboration', '55'), line('b', 'Veldt — platform collaboration', '45')], pages: [] })).toEqual([]);
  });

  it('the platform figures are deterministic decimals, and appear only when the module is on', () => {
    const evidence = [
      dataset('DS-01', {}),
      dataset('DS-02', { licence: 'CC-BY-NC-4.0', commercial_use: 'no' }),
      model('M-01', { lab_tested: '10', lab_confirmed: '1', lab_evidence: 'A-1' }),
      model('M-02', {}),
      activity('k1', '2026-01', 3),
      activity('k2', '2026-01', 1),
      row('l1', 'billing.invoice_line', { customer_name: 'Orrin — platform collaboration', amount: '100.10', currency: 'USD', period_start: '2026-09-01' }),
      row('l2', 'billing.invoice_line', { customer_name: 'Orrin — platform milestone', amount: '1000.00', currency: 'USD', period_start: '2026-03-01' }),
    ];
    const byKey = Object.fromEntries(platformMetrics(evidence).map((metric) => [metric.key, metric.value]));
    expect(byKey).toEqual({
      platform_datasets_clear: '1',
      platform_datasets_not_clear: '1',
      platform_models_lab_validated: '1',
      platform_models_not_validated: '1',
      platform_top_contributor_share: '0.7500',
      platform_revenue_ttm: '100.10',
      platform_milestones_ttm: '1000.00',
    });
    const off = pharmaMetrics({ currency: 'USD', evidence });
    const on = pharmaMetrics({ currency: 'USD', evidence, packModules: ['AI_PLATFORM'] });
    expect(off.metrics.some((metric) => metric.key.startsWith('platform_'))).toBe(false);
    expect(off.history?.rows.some((entry) => entry.key.startsWith('platform_'))).toBe(false);
    expect(on.metrics.filter((metric) => metric.key.startsWith('platform_'))).toHaveLength(7);
    expect(on.history?.rows.map((entry) => entry.key)).toEqual(expect.arrayContaining(['platform_collaboration', 'platform_milestones']));
  });
});
