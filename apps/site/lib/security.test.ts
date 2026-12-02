import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SECURITY } from './content';
import { securityFactsText } from './security';

const PAGE = fileURLToPath(new URL('../app/(en)/security/page.tsx', import.meta.url));

describe('the security facts table (T-214 item 13, review C-6)', () => {
  it('answers what a security reviewer asks first, one row each', () => {
    const labels = SECURITY.facts.map((fact) => fact.label);
    for (const area of ['Where it runs', 'Encryption', 'Tenant isolation', 'Audit trail', 'AI providers', 'People data', 'Sign-in', 'Uploads']) {
      expect(labels, area).toContain(area);
    }
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('states only what ships: no certification, guarantee or customer claim', () => {
    const copy = JSON.stringify(SECURITY).toLowerCase();
    for (const claim of ['certified', 'soc 2', 'iso 27001', 'guarantee', 'trusted by', 'our customers', 'compliant', 'military-grade', 'bank-grade']) {
      expect(copy, claim).not.toContain(claim);
    }
    // The region the privacy policy names, and the scanner live runs (T-103).
    expect(SECURITY.facts.find((fact) => fact.label === 'Where it runs')?.value).toContain('US East, Ohio');
    expect(SECURITY.facts.find((fact) => fact.label === 'Uploads')?.value).toContain('GuardDuty');
  });

  it('copies as one "Area: fact" line per row, with absolute links', () => {
    const text = securityFactsText().split('\n');
    expect(text).toHaveLength(SECURITY.facts.length);
    expect(text[0]).toMatch(/^Where it runs: /);
    expect(text.at(-1)).toContain('https://pactlab.ai/privacy/');
  });

  it('is a facts table on the page, not a grid of cards', () => {
    const page = readFileSync(PAGE, 'utf8');
    expect(page).toContain('<FactTable');
    expect(page).not.toContain('FeatureGrid');
  });

  it('keeps its meta description short enough for search (T-214 item 11)', () => {
    expect(SECURITY.intro.length).toBeLessThanOrEqual(155);
  });
});
