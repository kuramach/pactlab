import { describe, expect, it } from 'vitest';
import { DEAL_SECTION_RULES } from '@pactlab/domain';
import { CONFIDENTIAL_SECTIONS, DEAL_GROUPS, dealGroup, dealSection, dealStep, EVIDENCE_STEPS, openSections, PACK_TAB, sectionPaths } from './deal-tabs';

const id = '01900000-0000-7000-8000-00000000c003';

describe('dealSection', () => {
  it('finds the section for deal pages and their sub-pages', () => {
    expect(dealSection(id, `/deals/${id}`)).toBe('');
    expect(dealSection(id, `/deals/${id}/sources/upload/x`)).toBe('/sources');
    // The Evidence area (T-213g): Collect, Review and Browse are one chip; each keeps its URL.
    expect(dealSection(id, `/deals/${id}/evidence/abc`)).toBe('/sources');
    expect(dealSection(id, `/deals/${id}/documents`)).toBe('/sources');
    expect(dealStep(id, `/deals/${id}/documents`)).toBe('/documents');
    expect(dealStep(id, `/deals/${id}/sources/verified`)).toBe('/sources');
    expect(dealStep(id, `/deals/${id}/findings`)).toBeNull();
    expect(dealSection(id, `/deals/${id}/finances`)).toBe('/finances');
    expect(dealSection(id, `/deals/${id}/sourcesx`)).toBe('');
  });
});

describe('deal tabs (T-094 B13)', () => {
  it('has four tabs, and every former tab still has a home', () => {
    expect(DEAL_GROUPS.map((group) => group.label)).toEqual(['Overview', 'Diligence', 'Valuation', 'Close']);
    const paths = DEAL_GROUPS.flatMap((group) => group.sections.flatMap((section) => sectionPaths(section)));
    for (const former of ['', '/screening', '/raise', '/sources', '/evidence', '/finances', '/findings', '/claims', '/engineering', '/valuation', '/foresight', '/documents', '/post-close', '/team']) {
      expect(paths, former).toContain(former);
    }
    expect(new Set(paths).size).toBe(paths.length);
  });

  it('puts each page under its tab', () => {
    expect(dealGroup(dealSection(id, `/deals/${id}/documents`)).key).toBe('diligence');
    expect(dealGroup(dealSection(id, `/deals/${id}/findings/abc`)).key).toBe('diligence');
    expect(dealGroup(dealSection(id, `/deals/${id}/foresight`)).key).toBe('valuation');
    expect(dealGroup(dealSection(id, `/deals/${id}/terms`)).key).toBe('valuation');
    expect(dealGroup(dealSection(id, `/deals/${id}/post-close`)).key).toBe('close');
    expect(dealGroup(dealSection(id, `/deals/${id}/closing`)).key).toBe('close');
    expect(dealGroup(dealSection(id, `/deals/${id}`)).key).toBe('overview');
  });
});

describe('one Evidence area, and the pack tab after Finances (T-213g, items 24 and 25)', () => {
  const diligence = DEAL_GROUPS.find((group) => group.key === 'diligence')!;

  it('opens Diligence on the Evidence area: Collect, Review, Browse in order', () => {
    expect(diligence.sections[0]?.steps).toEqual(EVIDENCE_STEPS);
    expect(EVIDENCE_STEPS).toEqual(['/sources', '/documents', '/evidence']);
    expect(diligence.sections.map((section) => section.path)).not.toContain('/documents');
  });

  it('puts every pack tab right after Finances, and each pact shows exactly its own', () => {
    const paths = diligence.sections.map((section) => section.path);
    const finances = paths.indexOf('/finances');
    const packTabs = new Set(Object.values(PACK_TAB));
    const after = paths.slice(finances + 1, finances + 1 + packTabs.size);
    expect(new Set(after)).toEqual(packTabs);
    for (const [companyType, tab] of Object.entries(PACK_TAB)) {
      const open = openSections(diligence.sections, { companyType: companyType as keyof typeof PACK_TAB, sellerLed: false, packModules: [], counterparty: false, role: 'DEAL_LEAD' }).map((section) => section.path);
      // The pack's own tab is the first after Finances on its pact.
      expect(open[open.indexOf('/finances') + 1], companyType).toBe(tab);
    }
  });
});

describe('sections per pact (batch 2)', () => {
  it('every tab section has a rule deciding where it applies', () => {
    for (const group of DEAL_GROUPS) for (const section of group.sections) expect(Object.keys(DEAL_SECTION_RULES), section.path || '(summary)').toContain(section.path);
  });
});

describe('guests never see a tab they cannot open (T-213c)', () => {
  const open = (role: Parameters<typeof openSections>[1]['role'], counterparty = false) =>
    DEAL_GROUPS.flatMap((group) => openSections(group.sections, { companyType: 'SOFTWARE_SAAS', sellerLed: false, packModules: [], counterparty, role }).flatMap((section) => sectionPaths(section)));

  it('shows a seller guest only what the API lets them open', () => {
    const seller = open('TARGET_CONTRIBUTOR', true);
    for (const refused of ['/findings', '/valuation', '/foresight', '/screening', '/finances', '/engineering', '/regulatory', '/claims', '/post-close', '/ic', '/qoe', '/criticals']) expect(seller, refused).not.toContain(refused);
    for (const allowed of ['', '/team', '/documents', '/sources', '/evidence', '/terms', '/loi', '/financing', '/structuring', '/closing']) expect(seller, allowed).toContain(allowed);
  });

  it('keeps every tab for the deal lead, and evidence but not the buyer’s analysis for an adviser', () => {
    const lead = open('DEAL_LEAD');
    for (const path of ['/findings', '/valuation', '/criticals', '/post-close']) expect(lead).toContain(path);
    const adviser = open('ADVISER');
    expect(adviser).toContain('/findings');
    expect(adviser).not.toContain('/valuation');
  });

  it('hides nothing when the role cannot be read', () => {
    expect(open(null)).toContain('/valuation');
  });

  it('marks the buyer’s analysis as confidential, never what both sides share', () => {
    for (const path of ['/valuation', '/findings', '/criticals', '/ic']) expect(CONFIDENTIAL_SECTIONS.has(path), path).toBe(true);
    for (const path of ['', '/documents', '/terms', '/closing', '/team']) expect(CONFIDENTIAL_SECTIONS.has(path), path).toBe(false);
  });
});
