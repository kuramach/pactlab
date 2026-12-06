import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ENGINE_VALUATION_METHODS, METRIC_CALCULATORS } from '@pactlab/calculations';
import { PACK_IDS, PACK_LENSES, PACK_MODULE_IDS, PACK_MODULES, PACKS } from '@pactlab/domain';
import { PACK_RULES } from './findings/pack-rules';
import { describe, expect, it } from 'vitest';

/** The pack registry (domain) agrees with the calculators, the engine and the marketing site. */
describe('pack registry across packages', () => {
  it('every pack names a calculator and valuation methods that exist', () => {
    for (const id of PACK_IDS) {
      expect(METRIC_CALCULATORS[PACKS[id].metricCalculator], id).toBeDefined();
      for (const method of PACKS[id].valuationMethods) expect(ENGINE_VALUATION_METHODS, `${id}: ${method}`).toContain(method);
    }
  });

  it('every pack and module rule id resolves to a rule, and modules only extend packs that are built (T-199)', () => {
    for (const id of PACK_IDS) for (const rule of PACKS[id].findingRules) expect(PACK_RULES[rule], `${id}: ${rule}`).toBeDefined();
    for (const id of PACK_MODULE_IDS) {
      for (const rule of PACK_MODULES[id].findingRules) expect(PACK_RULES[rule], `${id}: ${rule}`).toBeDefined();
      for (const pack of PACK_MODULES[id].packs) expect(PACKS[pack].built, `${id} on ${pack}`).toBe(true);
    }
  });

  it('every lens rule id resolves to a rule, and a lens only extends a built pack (T-239)', () => {
    for (const lens of Object.values(PACK_LENSES)) {
      for (const rule of lens.findingRules) expect(PACK_RULES[rule], `${lens.id}: ${rule}`).toBeDefined();
      expect(PACKS[lens.companyType].built, lens.id).toBe(true);
    }
  });

  it('pack slugs are exactly the industries on the website', () => {
    const content = readFileSync(join(resolve(import.meta.dirname, '../../..'), 'apps/site/lib/content.ts'), 'utf8');
    const industries = content.slice(content.indexOf('export const INDUSTRIES'));
    const slugs = [...industries.matchAll(/^ {4}slug: '([a-z0-9-]+)',$/gm)].map((match) => match[1]);
    expect(PACK_IDS.map((id) => PACKS[id].slug).sort()).toEqual([...slugs].sort());
  });
});
