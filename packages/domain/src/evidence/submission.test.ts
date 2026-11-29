import { describe, expect, it } from 'vitest';
import { looksLikeSourceCode, normalizeSubmission, submissionDefinition, submittableEvidenceTypes, submittedEvidenceLabel, SUBMISSION_CITATION_FIELDS, type TargetDefinition } from '../index';

const context = { pactCurrency: 'USD', site: 'claude.example' };
const invoiceLine = () => {
  const found = submissionDefinition('billing.invoice_line');
  if (found.kind !== 'ok') throw new Error('billing.invoice_line is submittable');
  return found.definition as TargetDefinition;
};
const payload = { line_id: 'in_1:1', customer_id: 'cus_1', currency: 'usd', amount: '1,200.50', interval: 'monthly', created: '2026-10-01' };

describe('submitted evidence (T-084 submit_evidence)', () => {
  it('reads a record like a row of the standard template, with a provider-record locator', () => {
    const result = normalizeSubmission(invoiceLine(), { payload, citation: { url: 'https://example.com/invoice', quote: 'Invoice in_1, line 1' } }, context);
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.record).toMatchObject({
      evidenceType: 'billing.invoice_line',
      sourceSystem: 'mcp-agent',
      sourceRecordId: 'in_1:1',
      observedAt: '2026-10-01T00:00:00.000Z',
      locator: { kind: 'provider_record', system: 'mcp-agent', site: 'claude.example', resource: 'billing.invoice_line', id: 'in_1:1' },
    });
    expect(result.record.canonical).toMatchObject({ currency: 'USD', amount: '1200.5', interval: 'month', [SUBMISSION_CITATION_FIELDS.url]: 'https://example.com/invoice', [SUBMISSION_CITATION_FIELDS.quote]: 'Invoice in_1, line 1' });
  });

  it('refuses unknown types, people types and line-by-line statements', () => {
    expect(submissionDefinition('made.up')).toMatchObject({ kind: 'refused', code: 'UNKNOWN_EVIDENCE_TYPE' });
    expect(submissionDefinition('finance.pnl_line')).toMatchObject({ kind: 'refused', code: 'UNKNOWN_EVIDENCE_TYPE' });
    for (const type of ['services.headcount_month', 'healthcare.clinician_month', 'pharma.scientist', 'venture.cap_table_row'])
      expect(submissionDefinition(type), type).toMatchObject({ kind: 'refused', code: 'PEOPLE_DATA' });
    const open = submittableEvidenceTypes();
    expect(open).toContain('billing.invoice_line');
    expect(open).not.toContain('services.timesheet_month');
  });

  it('refuses fields the type does not have, missing or unreadable values', () => {
    expect(normalizeSubmission(invoiceLine(), { payload: { ...payload, notes: 'x' } }, context)).toMatchObject({ kind: 'refused', code: 'INVALID_PAYLOAD' });
    expect(normalizeSubmission(invoiceLine(), { payload: { ...payload, amount: 'lots' } }, context)).toMatchObject({ kind: 'refused', code: 'INVALID_PAYLOAD' });
    expect(normalizeSubmission(invoiceLine(), { payload: { ...payload, line_id: null } }, context)).toMatchObject({ kind: 'refused', code: 'INVALID_PAYLOAD' });
    expect(normalizeSubmission(invoiceLine(), { payload: { ...payload, customer_id: 'a\nb' } }, context)).toMatchObject({ kind: 'refused', code: 'INVALID_PAYLOAD' });
  });

  it('refuses people data and source code (rules 5 and 7)', () => {
    expect(normalizeSubmission(invoiceLine(), { payload: { ...payload, customer_name: 'jane@acme.example' } }, context)).toMatchObject({ kind: 'refused', code: 'PEOPLE_DATA' });
    expect(normalizeSubmission(invoiceLine(), { payload: { ...payload, customer_name: 'Call +1 415-555-0100' } }, context)).toMatchObject({ kind: 'refused', code: 'PEOPLE_DATA' });
    expect(normalizeSubmission(invoiceLine(), { payload, citation: { quote: 'function charge(customer) { return bill(customer); }' } }, context)).toMatchObject({ kind: 'refused', code: 'SOURCE_CODE' });
    expect(looksLikeSourceCode("import { x } from 'y'")).toBe(true);
    expect(looksLikeSourceCode('a;\nb;\nc;')).toBe(true);
    expect(looksLikeSourceCode('Renewal notice: 90 days before the term ends.')).toBe(false);
  });

  it('labels the person and the client', () => {
    expect(submittedEvidenceLabel('Lead (synthetic)', 'claude.example')).toBe('Submitted through MCP by Lead (synthetic) via claude.example');
  });
});
