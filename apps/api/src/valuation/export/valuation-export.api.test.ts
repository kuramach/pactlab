import 'reflect-metadata';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  addSyntheticDealMember,
  createSyntheticTenant,
  startTestDatabase,
  type SyntheticTenant,
  type TestDatabase,
} from '@pactlab/db/testing';
import { newId } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import ExcelJS from 'exceljs';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { JwtIdentityVerifier } from '../../auth/identity';
import type { ValuationRun } from '../valuation.repository';
import { excelNumber } from './xlsx';

const ISSUER = 'https://pactlab-test.example/';
const AUDIENCE = 'https://api.pactlab.test';
const CUSHION_TITLE = 'Retention well above the plan';

type Body = Record<string, unknown>;

/** T-208: export a scenario to Excel — the stored run, the side's own content only, audited. */
describe('valuation export API', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let a: SyntheticTenant;
  let b: SyntheticTenant;
  let key: CryptoKey;
  const tokens: Record<string, string> = {};
  const userIds: Record<string, string> = {};
  let evidenceId: string;
  let scenarioId: string;
  let run: ValuationRun;

  const token = (subject: string, org: string) =>
    new SignJWT({ org_id: org }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setSubject(subject).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime('5m').sign(key);

  const call = async (who: string, method: 'GET' | 'POST', url: string, payload?: Body, headers: Record<string, string> = {}) => {
    const response = await app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who]!}`, ...headers }, ...(payload ? { payload } : {}) });
    return response;
  };
  const json = async (who: string, method: 'GET' | 'POST', url: string, payload?: Body, headers?: Record<string, string>) => (await call(who, method, url, payload, headers)).json() as Body;
  const base = () => `/v1/deals/${a.dealId}`;
  const exportUrl = (id: string, deal = a.dealId) => `/v1/deals/${deal}/valuation/scenarios/${id}/export.xlsx`;

  async function accept(payload: Body) {
    const created = await json('analyst', 'POST', `${base()}/findings`, payload);
    const id = created['id'] as string;
    await json('analyst', 'POST', `${base()}/findings/${id}/reviews`, { expectedVersion: 1, decision: 'SUBMITTED', rationale: 'Ready' });
    const accepted = await call('reviewer', 'POST', `${base()}/findings/${id}/reviews`, { expectedVersion: 2, decision: 'ACCEPTED', rationale: 'Confirmed' });
    expect(accepted.statusCode).toBe(201);
    return id;
  }

  const evidenceLink = () => [{ evidenceItemId: evidenceId, commitSha: null, toolName: 'manual-review', toolVersion: '1.0.0', rulesetVersion: null, path: null, lineStart: null, lineEnd: null }];

  async function workbookOf(response: { rawPayload: Buffer }) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(response.rawPayload as never);
    return workbook;
  }

  const allText = (workbook: ExcelJS.Workbook) => {
    const parts: string[] = [];
    workbook.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => parts.push(String(cell.value && typeof cell.value === 'object' && 'formula' in cell.value ? cell.value.formula : cell.value)))));
    return parts.join('\n');
  };

  const valueBeside = (sheet: ExcelJS.Worksheet, label: string) => {
    let value: ExcelJS.CellValue = null;
    sheet.eachRow((row) => {
      if (row.getCell(1).value === label) value = row.getCell(2).value;
    });
    return value;
  };

  beforeAll(async () => {
    db = await startTestDatabase();
    a = await createSyntheticTenant(db.owner, 'Alpha');
    b = await createSyntheticTenant(db.owner, 'Bravo');
    const pair = await generateKeyPair('RS256');
    key = pair.privateKey;
    const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256' };
    const identityVerifier = new JwtIdentityVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: createLocalJWKSet({ keys: [jwk] }) });
    app = await createApp({ prisma: db.prisma, identityVerifier, logger: createLogger('api-test', { level: 'silent' }) });
    tokens['lead'] = await token(a.subject, a.auth0OrganizationId);
    userIds['lead'] = a.userId;
    tokens['other'] = await token(b.subject, b.auth0OrganizationId);
    for (const role of ['ANALYST', 'REVIEWER', 'TARGET_CONTRIBUTOR'] as const) {
      const member = await addSyntheticDealMember(db.owner, a, role);
      tokens[role.toLowerCase()] = await token(member.subject, a.auth0OrganizationId);
      userIds[role.toLowerCase()] = member.userId;
    }
    const connection = await json('lead', 'POST', `${base()}/connections`, { provider: 'csv', displayName: 'TroubledCo export', mode: 'FIXTURE', config: { datasets: ['TroubledCo/customers.csv'] } });
    await call('lead', 'POST', `${base()}/sync-runs`, { connectionId: connection['id'] }, { 'idempotency-key': `sync-${newId()}` });
    evidenceId = ((await json('lead', 'GET', `${base()}/evidence`))['items'] as { id: string }[])[0]!.id;

    const drag = await accept({
      domain: 'FINANCIAL',
      title: 'Customer churn understated',
      description: 'Churned accounts still billed in the export.',
      severity: 'HIGH',
      confidence: 'HIGH',
      evidence: evidenceLink(),
      pricedRisk: { type: 'PRICE_REDUCTION', currency: 'USD', low: '1000000', high: '3000000', basis: 'Churn-adjusted ARR' },
      direction: -1,
    });
    await accept({
      domain: 'COMMERCIAL',
      title: CUSHION_TITLE,
      description: 'Net revenue retention runs above plan.',
      severity: 'INFO',
      confidence: 'MEDIUM',
      evidence: evidenceLink(),
      pricedRisk: null,
      direction: 1,
      valueConfirmation: { valueDriver: 'Expansion revenue', impliedValue: { low: '500000', high: '900000', currency: 'USD' }, basis: 'Cohort expansion' },
    });
    const created = await json('analyst', 'POST', `${base()}/valuation/scenarios`, {
      name: 'Base case',
      values: {
        assumptions: { method: 'ARR_MULTIPLE', arr: '10000000.00', multiple: '6.5' },
        bridge: { cash: '2000000', debt: '5000000', debtLikeItems: '500000', workingCapitalAdjustment: '-250000' },
        stockConsiderationShare: '0',
        findingLinks: [{ findingId: drag, point: 'MID' }],
        lbo: null,
        accretionDilution: null,
        sensitivity: null,
      },
    });
    scenarioId = (created['scenario'] as { id: string }).id;
    const ran = await json('analyst', 'POST', `${base()}/valuation/scenarios/${scenarioId}/runs`, { expectedVersion: 1 });
    run = ran['latestRun'] as ValuationRun;
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    await db?.stop();
  });

  it('exports the stored run as four sheets, stamped with the user, side and version, and audits it', async () => {
    const response = await call('lead', 'GET', exportUrl(scenarioId));
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(response.headers['content-disposition']).toBe('attachment; filename="Base_case-v2.xlsx"');
    const workbook = await workbookOf(response);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['Summary', 'Assumptions', 'Findings', 'Bridge']);
    const summary = workbook.getWorksheet('Summary')!;
    expect(valueBeside(summary, 'Enterprise value')).toBe(excelNumber(run.result.enterpriseValue.amount));
    expect(valueBeside(summary, 'Cash at close')).toBe(excelNumber(run.result.bridge.cashAtClose.amount));
    expect(valueBeside(summary, 'Scenario version')).toBe(2);
    expect(valueBeside(summary, 'Exporting side')).toBe('Buyer');
    expect(String(valueBeside(summary, 'Exported by'))).toContain(a.userId);
    // The bridge total is a formula over the Assumptions sheet, cached at the stored figure.
    const bridge = workbook.getWorksheet('Bridge')!;
    const total = bridge.getCell(`B${bridge.rowCount}`).value as ExcelJS.CellFormulaValue;
    expect(total.formula).toMatch(/^B\d+/);
    expect(total.result).toBe(excelNumber(run.result.bridge.cashAtClose.amount));
    // Every figure carries its source: the drag cites the evidence record, with its trust level.
    const text = allText(workbook);
    expect(text).toContain('TroubledCo export (csv)');
    expect(text).toMatch(/\d · (Typed|Uploaded|Rinsed|Pulled|Triangulated)/);
    // The buyer side's own confidential ledger is in a buyer-side export.
    expect(text).toContain(CUSHION_TITLE);

    const audited = (await db.owner.query(`SELECT actor_user_id, outcome FROM audit_events WHERE action = 'valuation.exported' AND target_id = $1`, [scenarioId])) as { rows: { actor_user_id: string; outcome: string }[] };
    expect(audited.rows).toEqual([{ actor_user_id: a.userId, outcome: 'SUCCEEDED' }]);
  });

  it('keeps the export from the seller side and other tenants (the wall)', async () => {
    // The seller's contributor on a buyer-led pact gets no export at all, and the denial is audited.
    const denied = await call('target_contributor', 'GET', exportUrl(scenarioId));
    expect(denied.statusCode).toBe(403);
    expect(denied.rawPayload.includes(Buffer.from(CUSHION_TITLE))).toBe(false);
    const audit = (await db.owner.query(`SELECT count(*)::int AS n FROM audit_events WHERE actor_user_id = $1 AND action = 'valuation.exported' AND outcome = 'DENIED'`, [userIds['target_contributor']])) as { rows: { n: number }[] };
    expect(audit.rows[0]?.n).toBe(1);
    expect((await call('other', 'GET', exportUrl(scenarioId))).statusCode).toBe(404);
    expect((await call('other', 'GET', exportUrl(scenarioId, b.dealId))).statusCode).toBe(404);
  });

  it('writes a seller-side export, on a seller-led pact, without the buyer-confidential ledger or persona', async () => {
    await db.owner.query(`UPDATE deals SET initiated_by = 'SELLER' WHERE id = $1`, [a.dealId]);
    try {
      const response = await call('lead', 'GET', exportUrl(scenarioId));
      expect(response.statusCode).toBe(200);
      const workbook = await workbookOf(response);
      expect(valueBeside(workbook.getWorksheet('Summary')!, 'Exporting side')).toBe('Seller');
      const text = allText(workbook);
      expect(text).not.toContain(CUSHION_TITLE);
      expect(text).not.toContain('Expansion revenue');
      expect(text).not.toContain('Confirmed value');
      expect(text).not.toMatch(/persona/i);
      // The seller's own figures are all there.
      expect(text).toContain('Customer churn understated');
    } finally {
      await db.owner.query(`UPDATE deals SET initiated_by = 'BUYER' WHERE id = $1`, [a.dealId]);
    }
  });

  it('asks for a run before exporting a scenario that has none', async () => {
    const created = await json('analyst', 'POST', `${base()}/valuation/scenarios`, {
      name: 'Not yet run',
      values: { assumptions: { method: 'ARR_MULTIPLE', arr: '1000000', multiple: '4' }, bridge: { cash: '0', debt: '0', debtLikeItems: '0', workingCapitalAdjustment: '0' }, stockConsiderationShare: '0', findingLinks: [], lbo: null, accretionDilution: null, sensitivity: null },
    });
    const response = await call('lead', 'GET', exportUrl((created['scenario'] as { id: string }).id));
    expect(response.statusCode).toBe(422);
  });
});
