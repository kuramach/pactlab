import 'reflect-metadata';
import { quickBooksFixtureStripeExport } from '@pactlab/connectors';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { VERIFIED_DEMO_PACTS } from './demo-verified';
import { NORTHWIND_COMPANIES, northwindDefects, stripeTwinFileName, writeVerifiedDemoData } from './verified-demo-data';

describe('verified-sources/northwind demo data (T-200n)', () => {
  const out = mkdtempSync(join(tmpdir(), 'pactlab-verified-demo-'));
  const folder = writeVerifiedDemoData(out);
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  it('publishes the Stripe twin of every company the demo pacts connect, byte for byte from the fixture', () => {
    expect([...NORTHWIND_COMPANIES].sort()).toEqual(VERIFIED_DEMO_PACTS.map((pact) => pact.company).sort());
    for (const company of NORTHWIND_COMPANIES) expect(readFileSync(join(folder, stripeTwinFileName(company)), 'utf8')).toBe(quickBooksFixtureStripeExport(company));
  });

  it("the README lists each planted defect and its draft, from the runbook's table", () => {
    const readme = readFileSync(join(folder, 'README.md'), 'utf8');
    const { table, clean } = northwindDefects(readFileSync(join(import.meta.dirname, '../../../../docs/runbooks/verified-sources.md'), 'utf8'));
    expect(readme).toContain(table);
    expect(readme).toContain(clean);
    for (const draft of ['The connected ledger may not be the target company', 'Monthly revenue grows too smoothly', "Revenue in QuickBooks Online doesn't match Stripe"]) expect(table).toContain(draft);
  });

  it('refuses a runbook without the table rather than publishing an empty README', () => {
    expect(() => writeVerifiedDemoData(out, '# Verified sources\n')).toThrow(/no northwind-cooked table/);
  });
});
