import { describe, expect, it } from 'vitest';
import { concessionMismatchCheck, leaseFileTermsCheck, readLeaseFiles, type KeyedLeaseFile, type PmLeaseTerms } from './lease-files';
import { propertyForensics } from './property';

const leaseFile = (documentId: string, unit: string, lines: { start?: string; end?: string; rent?: string; concession?: string | null } = {}) => [
  {
    documentId,
    pageNumber: 1,
    text: [
      'Residential Lease Agreement (synthetic)',
      `This residential lease agreement is made between Briarwood Commons Owner LLC (synthetic), the landlord, and Resident 012 (synthetic), the resident.`,
      `The premises are Unit ${unit} at Briarwood Commons.`,
      `The term runs from ${lines.start ?? '2026-03-04'} to ${lines.end ?? '2027-03-04'}.`,
    ].join('\n'),
  },
  {
    documentId,
    pageNumber: 2,
    text: [
      `For the premises, the monthly rent is $${lines.rent ?? '1,734.20'}, due on the first day of each month.`,
      lines.concession === null ? 'Utilities are paid by the resident.' : lines.concession ? `Resident 012 (synthetic) receives a rent concession of $${lines.concession} a month for the term.` : 'No rent concession is granted.',
      'Signed by the landlord and the resident.',
    ].join('\n'),
  },
];

const terms = (unitKey: string, over: Partial<PmLeaseTerms> = {}): PmLeaseTerms => ({ evidenceId: `l-${unitKey}`, unitKey, status: 'ACTIVE', start: '2024-03-04', end: '2027-03-04', rent: '1734.20', rentChangedOn: '2026-03-04', concessionMonthly: '0', ...over });
const keyed = (pages: ReturnType<typeof leaseFile>, unitKey: string | null): KeyedLeaseFile => {
  const [file] = readLeaseFiles(pages);
  const { unit: _unit, ...rest } = file!;
  return { ...rest, unitKey };
};

describe('reading multifamily lease files', () => {
  it('reads the unit, term, rent and concession by their fixed sentences, quoting clauses that name no one', () => {
    const [file] = readLeaseFiles(leaseFile('d1', 'A-112', { concession: '150.00' }));
    expect(file).toMatchObject({ documentId: 'd1', unit: 'A-112', start: '2026-03-04', end: '2027-03-04' });
    expect(file?.rent?.toFixed(2)).toBe('1734.20');
    expect(file?.concession?.toFixed(2)).toBe('150.00');
    expect(file?.rentQuote).toEqual({ documentId: 'd1', pageNumber: 2, quote: 'monthly rent is $1,734.20, due on the first day of each month.' });
    expect(file?.concessionQuote?.quote).toBe('rent concession of $150.00 a month for the term.');
    expect(file?.termQuote?.pageNumber).toBe(1);
    expect(JSON.stringify(file)).not.toMatch(/Resident|\(synthetic\)/);
  });

  it('reads "no concession" as zero and silence as absent', () => {
    expect(readLeaseFiles(leaseFile('d1', 'A-112', { concession: '' }))[0]?.concession?.toFixed(2)).toBe('0.00');
    expect(readLeaseFiles(leaseFile('d1', 'A-112', { concession: null }))[0]?.concession).toBeNull();
  });

  it('skips abstracts, other documents and a lease naming no unit', () => {
    const abstract = leaseFile('d2', 'A-113').map((page, i) => (i === 0 ? { ...page, text: page.text.replace('Residential Lease Agreement', 'Residential lease abstract') } : page));
    const memo = [{ documentId: 'd3', pageNumber: 1, text: 'Offering memorandum (synthetic). The monthly rent is $1,500.00.' }];
    const noUnit = leaseFile('d4', 'A-114').map((page) => ({ ...page, text: page.text.replace(/The premises are Unit A-114 at Briarwood Commons\./, '') }));
    expect(readLeaseFiles([...abstract, ...memo, ...noUnit])).toEqual([]);
  });
});

describe('lease files against the system', () => {
  it('passes files that agree, a renewal starting the day the system changed the rent included', () => {
    const files = [keyed(leaseFile('d1', 'A-112'), 'k1'), keyed(leaseFile('d2', 'A-113', { start: '2024-03-04', concession: '100.00' }), 'k2')];
    const leases = [terms('k1'), terms('k2', { concessionMonthly: '100.00' })];
    expect(leaseFileTermsCheck(files, leases)).toMatchObject({ outcome: 'PASS', direction: 0, figures: { files: '2', rentDiffers: '0', datesDiffer: '0' } });
    expect(concessionMismatchCheck(files, leases)).toMatchObject({ outcome: 'PASS', figures: { files: '2', missing: '0' } });
  });

  it('flags rent and dates that differ, citing the clauses, by count only', () => {
    const files = [keyed(leaseFile('d1', 'A-112', { rent: '1,650.00' }), 'k1'), keyed(leaseFile('d2', 'A-113', { end: '2026-12-31' }), 'k2'), keyed(leaseFile('d3', 'A-114'), 'k3')];
    const result = leaseFileTermsCheck(files, [terms('k1'), terms('k2'), terms('k3')]);
    expect(result).toMatchObject({ check: 'CONCESSION_MISMATCH', key: 'lease-file-terms', outcome: 'FLAG', direction: -1, figures: { files: '3', rentDiffers: '1', datesDiffer: '1', rentDifferenceMonthly: '84.20' } });
    expect(result.evidenceIds).toEqual(['l-k1', 'l-k2']);
    expect(result.quotes?.map((q) => q.documentId)).toEqual(['d1', 'd2']);
    expect(result.title).toBe('2 leases in the system differ from the signed lease files');
    expect(JSON.stringify({ ...result, evidenceIds: [] })).not.toMatch(/Resident|A-11\d|k1|k2/);
  });

  it('flags a concession in a signed file the system is missing; one recorded larger in the system passes', () => {
    const files = [keyed(leaseFile('d1', 'A-112', { concession: '150.00' }), 'k1'), keyed(leaseFile('d2', 'A-113', { concession: '50.00' }), 'k2')];
    const result = concessionMismatchCheck(files, [terms('k1'), terms('k2', { concessionMonthly: '100.00' })]);
    expect(result).toMatchObject({ key: 'concession-mismatch', outcome: 'FLAG', direction: -1, title: '1 concession in the signed leases missing from the system', figures: { missing: '1', understated: '0', monthlyDifference: '150.00' } });
    expect(result.quotes).toEqual([{ documentId: 'd1', pageNumber: 2, quote: 'rent concession of $150.00 a month for the term.' }]);
    expect(result.evidenceIds).toEqual(['l-k1']);
  });

  it('compares only each unit’s latest file, and counts files for units the system holds no lease for', () => {
    const old = keyed(leaseFile('d1', 'A-112', { start: '2024-03-04', end: '2025-03-04', rent: '1,600.00' }), 'k1');
    const current = keyed(leaseFile('d2', 'A-112'), 'k1');
    const stranger = keyed(leaseFile('d3', 'Z-999'), null);
    expect(leaseFileTermsCheck([old, current, stranger], [terms('k1')])).toMatchObject({ outcome: 'PASS', figures: { files: '1', unmatchedFiles: '1' } });
  });

  it('is not available without lease files, and propertyForensics says so', () => {
    expect(leaseFileTermsCheck([], [terms('k1')]).outcome).toBe('NOT_AVAILABLE');
    expect(concessionMismatchCheck([keyed(leaseFile('d1', 'A-112', { concession: null }), 'k1')], [terms('k1')]).outcome).toBe('NOT_AVAILABLE');
    const results = propertyForensics({ properties: [], leases: [], units: [], ledger: [], pulledAt: new Date('2026-11-29T00:00:00Z') });
    expect(results.filter((r) => r.check === 'CONCESSION_MISMATCH').map((r) => [r.key, r.outcome])).toEqual([
      ['lease-file-terms', 'NOT_AVAILABLE'],
      ['concession-mismatch', 'NOT_AVAILABLE'],
    ]);
  });
});
