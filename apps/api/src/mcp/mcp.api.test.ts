import 'reflect-metadata';
import { createHash, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { defaultPromptRegistry, ScriptedModelTransport, TransportClaudeGateway } from '@pactlab/ai';
import { seedSynthetic } from '@pactlab/db/seed';
import { startTestDatabase, type TestDatabase } from '@pactlab/db/testing';
import { newId } from '@pactlab/domain';
import { createLogger } from '@pactlab/observability';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { DisabledIdentityVerifier } from '../auth/identity';
import { demoModelResponse, seedDemo } from '../demo-seed/seed';
import { InMemoryObjectStore } from '../documents/testing';
import { SignatureMalwareScanner } from '../documents/upload-policy';
import type { EmailSender, OutboundEmail } from '../email-login/email-sender';
import { FixtureClientMetadataFetcher } from '../oauth/client-metadata';

const SECRET = 'mcp-test-secret-'.padEnd(48, 'x');
const ISSUER = 'https://app.pactlab.test';
const RESOURCE = 'https://app.pactlab.test/v1/mcp';
const CHARLIE = '01900000-0000-7000-8000-00000000c001';
const TROUBLED = '01900000-0000-7000-8c00-0000000d0002';
const REDIRECT = 'http://127.0.0.1:33418/callback';
const CIMD = 'https://claude.example/oauth/client.json';

type Body = Record<string, unknown>;

class CapturingEmailSender implements EmailSender {
  readonly name = 'capture';
  readonly sent: OutboundEmail[] = [];
  async send(message: OutboundEmail) {
    this.sent.push(message);
  }
}

/** T-084: Pactlab's OAuth for MCP and the read-only MCP tools, end to end over HTTP with the real MCP SDK client. */
describe('MCP server with Pactlab OAuth', () => {
  let db: TestDatabase;
  let app: NestFastifyApplication;
  let base = '';
  const mail = new CapturingEmailSender();
  const clients: Client[] = [];

  async function call(method: 'GET' | 'POST' | 'DELETE', url: string, payload?: Body | string, bearer?: string, contentType?: string) {
    const response = await app.inject({
      method,
      url,
      headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(contentType ? { 'content-type': contentType } : {}) },
      ...(payload !== undefined ? { payload } : {}),
    });
    return { status: response.statusCode, headers: response.headers, body: (response.body ? response.json() : null) as Body };
  }
  const form = (fields: Record<string, string>) => call('POST', '/v1/oauth/token', new URLSearchParams(fields).toString(), undefined, 'application/x-www-form-urlencoded');

  // Sign-in codes are rate-limited per person (5 in 15 minutes): one session each, reused.
  const sessions = new Map<string, string>();
  async function signIn(email: string): Promise<string> {
    const known = sessions.get(email);
    if (known) return known;
    const before = mail.sent.length;
    await call('POST', '/v1/auth/email/start', { email });
    for (let i = 0; i < 50 && mail.sent.length === before; i += 1) await new Promise((r) => setTimeout(r, 10));
    const code = /\b(\d{6})\b/.exec(mail.sent.at(-1)?.text ?? '')?.[1];
    const token = (await call('POST', '/v1/auth/email/verify', { email, code })).body['token'] as string;
    sessions.set(email, token);
    return token;
  }

  function pkce() {
    const verifier = randomBytes(32).toString('base64url');
    return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
  }

  /** The browser half: the consent page approves; returns the code from the redirect. */
  async function authorize(session: string, clientId: string, challenge: string, extra: Record<string, string> = {}) {
    const params = { response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', resource: RESOURCE, state: 'xyz', ...extra };
    const check = await call('POST', '/v1/oauth/authorize/check', { params }, session);
    const decided = await call('POST', '/v1/oauth/authorize', { params, approve: true }, session);
    const redirect = typeof decided.body['redirectTo'] === 'string' ? new URL(decided.body['redirectTo'] as string) : null;
    return { check: check.body, redirect, code: redirect?.searchParams.get('code') ?? '' };
  }

  async function connect(clientId: string, session: string, scope?: string) {
    const { verifier, challenge } = pkce();
    const { code } = await authorize(session, clientId, challenge, scope ? { scope } : {});
    const tokens = await form({ grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier, resource: RESOURCE });
    expect(tokens.status, JSON.stringify(tokens.body)).toBe(200);
    return tokens.body as { access_token: string; refresh_token: string; scope: string };
  }

  async function mcp(accessToken: string): Promise<Client> {
    const client = new Client({ name: 'pactlab-test', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/v1/mcp`), { requestInit: { headers: { authorization: `Bearer ${accessToken}` } } }));
    clients.push(client);
    return client;
  }
  const json = (result: unknown) => JSON.parse((((result as { content?: { text: string }[] }).content ?? [])[0]?.text) ?? 'null') as Body;

  async function registerClient(): Promise<string> {
    const registered = await call('POST', '/v1/oauth/register', { client_name: 'Synthetic desktop client', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none' });
    expect(registered.status, JSON.stringify(registered.body)).toBe(201);
    return registered.body['client_id'] as string;
  }

  beforeAll(async () => {
    db = await startTestDatabase();
    await seedSynthetic(db.owner, db.prisma);
    const synthetic = { modelId: 'synthetic-fixture', effort: 'low' } as const;
    const store = new InMemoryObjectStore();
    app = await createApp({
      prisma: db.prisma,
      identityVerifier: new DisabledIdentityVerifier(),
      logger: createLogger('api-test', { level: 'silent' }),
      uploads: { objectStore: store, malwareScanner: new SignatureMalwareScanner() },
      documents: {
        objectStore: store,
        malwareScanner: new SignatureMalwareScanner(),
        gateway: new TransportClaudeGateway({ transport: new ScriptedModelTransport(demoModelResponse), registry: defaultPromptRegistry(), routes: { balanced: synthetic, deep_review: synthetic, fast: synthetic } }),
      },
      emailLogin: { tokenSecret: SECRET, emailSender: mail },
      foresightAutoBaseline: false,
      mcp: {
        issuer: ISSUER,
        resource: RESOURCE,
        clientMetadata: new FixtureClientMetadataFetcher({ [CIMD]: { client_id: CIMD, client_name: 'Claude (synthetic)', redirect_uris: [REDIRECT] } }),
      },
    });
    await seedDemo(app, db.prisma);
    await db.owner.query(`INSERT INTO organization_flags (organization_id, mcp_enabled) VALUES ($1, true) ON CONFLICT (organization_id) DO UPDATE SET mcp_enabled = true`, [CHARLIE]);
    await app.listen({ port: 0, host: '127.0.0.1' });
    base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  // Seeds the whole demo (every pack), which grows with each pack; on a busy CI runner it passed 240 s (2026-12-01).
  }, process.env['CI'] || process.env['PACTLAB_BUSY_HOST'] ? 600_000 : 240_000);

  afterAll(async () => {
    for (const client of clients) await client.close().catch(() => undefined);
    await app?.close();
    await db?.stop();
  });

  it('an unauthenticated MCP request points the client at the protected-resource metadata', async () => {
    const response = await call('POST', '/v1/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(response.status).toBe(401);
    expect(response.headers['www-authenticate']).toBe('Bearer resource_metadata="https://app.pactlab.test/.well-known/oauth-protected-resource/v1/mcp", scope="mcp:read"');
    // A Pactlab session token is not an MCP token.
    const session = await signIn('lead@charlie.example');
    expect((await call('POST', '/v1/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, session)).status).toBe(401);
  });

  it('a registered client: consent, code with iss and state, tokens, then the read-only tools', async () => {
    const session = await signIn('lead@charlie.example');
    const clientId = await registerClient();
    const { verifier, challenge } = pkce();
    const { check, redirect, code } = await authorize(session, clientId, challenge);
    expect(check).toMatchObject({ kind: 'consent', client: { name: 'Synthetic desktop client', verified: false }, redirectHost: '127.0.0.1:33418' });
    expect(redirect?.searchParams.get('iss')).toBe(ISSUER);
    expect(redirect?.searchParams.get('state')).toBe('xyz');

    // A wrong verifier fails, and the code is then spent.
    expect((await form({ grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: pkce().verifier })).body).toMatchObject({ error: 'invalid_grant' });
    expect((await form({ grant_type: 'authorization_code', code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier })).body).toMatchObject({ error: 'invalid_grant' });

    const tokens = await connect(clientId, session);
    expect(tokens.scope).toBe('mcp:read');
    const client = await mcp(tokens.access_token);
    const names = (await client.listTools()).tools.map((tool) => tool.name).sort();
    expect(names).toEqual(['get_claims_register', 'get_deal_summary', 'get_findings', 'get_foresight', 'get_post_close_register', 'get_valuation_bridge', 'list_deals', 'run_valuation_scenario', 'search_evidence']);
    expect((await client.listPrompts()).prompts.map((prompt) => prompt.name).sort()).toEqual(['prep_me_for_ic', 'screen_this_deal', 'what_will_the_investor_find']);

    const deals = json(await client.callTool({ name: 'list_deals', arguments: {} }))['deals'] as { id: string; name: string }[];
    expect(deals.map((deal) => deal.id)).toContain(TROUBLED);
    const findings = json(await client.callTool({ name: 'get_findings', arguments: { dealId: TROUBLED, direction: -1 } }));
    expect((findings['items'] as unknown[]).length).toBeGreaterThan(0);
    expect((findings['items'] as { direction: number }[]).every((finding) => finding.direction === -1)).toBe(true);

    // A what-if changes the bridge and saves nothing.
    const bridge = json(await client.callTool({ name: 'get_valuation_bridge', arguments: { dealId: TROUBLED } }));
    const scenario = (bridge['scenarios'] as { scenario: { id: string; version: number } }[])[0]!.scenario;
    const assumptions = (await db.owner.query(`SELECT values FROM valuation_assumption_sets WHERE scenario_id = $1 ORDER BY version DESC LIMIT 1`, [scenario.id]).catch(() => ({ rows: [] }))).rows as { values: { assumptions: Record<string, string> } }[];
    const field = Object.entries(assumptions[0]?.values.assumptions ?? { multiple: '4' }).find(([key, value]) => key !== 'method' && typeof value === 'string')![0];
    const before = await db.owner.query(`SELECT count(*)::int AS n FROM audit_events WHERE deal_id = $1 AND action = 'valuation.run'`, [TROUBLED]);
    const whatIf = await client.callTool({ name: 'run_valuation_scenario', arguments: { dealId: TROUBLED, scenarioId: scenario.id, assumptions: { [field]: '9' } } });
    expect(whatIf.isError, JSON.stringify(whatIf.content)).toBeFalsy();
    expect(json(whatIf)['result']).toBeDefined();
    expect(await db.owner.query(`SELECT count(*)::int AS n FROM audit_events WHERE deal_id = $1 AND action = 'valuation.run'`, [TROUBLED])).toMatchObject({ rows: before.rows });
    const after = json(await client.callTool({ name: 'get_valuation_bridge', arguments: { dealId: TROUBLED } }));
    expect((after['scenarios'] as { scenario: { version: number } }[])[0]!.scenario.version).toBe(scenario.version);

    // Every call is audited with tool and client.
    const audited = await db.owner.query(`SELECT target_id FROM audit_events WHERE action = 'mcp.tool_called' AND deal_id = $1`, [TROUBLED]);
    expect(audited.rows.some((row) => String((row as { target_id: string }).target_id).startsWith(`get_findings · ${clientId}`))).toBe(true);
  });

  it('a client identified by its metadata document is shown as verified', async () => {
    const session = await signIn('lead@charlie.example');
    const { check } = await authorize(session, CIMD, pkce().challenge);
    expect(check).toMatchObject({ kind: 'consent', client: { name: 'Claude (synthetic)', host: 'claude.example', verified: true } });
    const tokens = await connect(CIMD, session);
    expect((await (await mcp(tokens.access_token)).listTools()).tools.length).toBe(9);
  });

  it('refuses: an unregistered redirect (shown, never redirected), a foreign resource, a private-address metadata URL', async () => {
    const session = await signIn('lead@charlie.example');
    const clientId = await registerClient();
    const { challenge } = pkce();
    const base = { response_type: 'code', client_id: clientId, code_challenge: challenge, code_challenge_method: 'S256', resource: RESOURCE };
    expect((await call('POST', '/v1/oauth/authorize/check', { params: { ...base, redirect_uri: 'https://evil.example/cb' } }, session)).body).toMatchObject({ kind: 'error' });
    const foreign = await call('POST', '/v1/oauth/authorize/check', { params: { ...base, redirect_uri: REDIRECT, resource: 'https://other.example/mcp' } }, session);
    expect(foreign.body).toMatchObject({ kind: 'redirect' });
    expect(new URL(foreign.body['redirectTo'] as string).searchParams.get('error')).toBe('invalid_target');
    expect((await call('POST', '/v1/oauth/authorize/check', { params: { ...base, client_id: 'https://127.0.0.1/client.json', redirect_uri: REDIRECT } }, session)).body).toMatchObject({ kind: 'error' });
    expect((await call('POST', '/v1/oauth/register', { client_name: 'Bad', redirect_uris: ['http://evil.example/cb'] })).body).toMatchObject({ error: 'invalid_redirect_uri' });
  });

  it('refresh rotates; replaying an old refresh token revokes the grant and its access token stops working', async () => {
    const session = await signIn('lead@charlie.example');
    const clientId = await registerClient();
    const first = await connect(clientId, session);
    const second = await form({ grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: clientId, resource: RESOURCE });
    expect(second.status).toBe(200);
    const fresh = second.body as { access_token: string; refresh_token: string };
    expect((await (await mcp(fresh.access_token)).listTools()).tools.length).toBe(9);
    expect((await form({ grant_type: 'refresh_token', refresh_token: first.refresh_token, client_id: clientId })).body).toMatchObject({ error: 'invalid_grant' });
    expect((await call('POST', '/v1/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, fresh.access_token)).status).toBe(401);
  });

  it('another organization sees none of this one, through any tool', async () => {
    const other = newId();
    const user = newId();
    await db.owner.query(`INSERT INTO organizations (id, name, slug, auth_method, updated_at) VALUES ($1, 'Elsewhere (synthetic)', $2, 'EMAIL_CODE', now())`, [other, `elsewhere-${other.slice(-8)}`]);
    await db.owner.query(`INSERT INTO organization_flags (organization_id, mcp_enabled) VALUES ($1, true)`, [other]);
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, 'Elsewhere lead (synthetic)', 'lead@elsewhere.example')`, [user, `pactlab|${user}`]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'ORG_OWNER')`, [newId(), other, user]);
    const tokens = await connect(await registerClient(), await signIn('lead@elsewhere.example'));
    const client = await mcp(tokens.access_token);
    expect(json(await client.callTool({ name: 'list_deals', arguments: {} }))['deals']).toEqual([]);
    for (const name of ['get_findings', 'get_valuation_bridge', 'search_evidence', 'get_deal_summary', 'get_foresight']) {
      expect((await client.callTool({ name, arguments: { dealId: TROUBLED } })).isError, name).toBe(true);
    }
  });

  it('a target contributor on the pact cannot read the buyer-only valuation', async () => {
    const user = newId();
    await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, 'Seller contributor (synthetic)', 'seller@charlie-target.example')`, [user, `pactlab|${user}`]);
    await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'MEMBER')`, [newId(), CHARLIE, user]);
    await db.owner.query(`INSERT INTO deal_memberships (id, organization_id, deal_id, user_id, role) VALUES ($1, $2, $3, $4, 'TARGET_CONTRIBUTOR')`, [newId(), CHARLIE, TROUBLED, user]);
    const client = await mcp((await connect(await registerClient(), await signIn('seller@charlie-target.example'))).access_token);
    expect((await client.callTool({ name: 'get_valuation_bridge', arguments: { dealId: TROUBLED } })).isError).toBe(true);
    expect((await client.callTool({ name: 'run_valuation_scenario', arguments: { dealId: TROUBLED, scenarioId: newId() } })).isError).toBe(true);
  });

  it('value confirmations need the confidential scope', async () => {
    // A value confirmation (a cushion: value confirmed, not price paid), recorded as a lead would.
    const session0 = await signIn('lead@charlie.example');
    const created = await call('POST', `/v1/deals/${TROUBLED}/findings`, {
      domain: 'FINANCIAL', title: 'Synthetic cushion', description: 'Renewals ahead of plan (synthetic).', severity: 'LOW', confidence: 'HIGH',
      direction: 1, valueConfirmation: { valueDriver: 'Renewal rate', basis: 'Synthetic basis.' }, directionRationale: 'Confirms value (synthetic).',
    }, session0);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const session = await signIn('lead@charlie.example');
    const plain = await mcp((await connect(await registerClient(), session)).access_token);
    const wide = await mcp((await connect(await registerClient(), session, 'mcp:read mcp:confidential')).access_token);
    const cushions = (result: Body) => (result['items'] as { direction: number; valueConfirmation?: unknown }[]).filter((item) => item.direction === 1 && item.valueConfirmation).length;
    expect(cushions(json(await plain.callTool({ name: 'get_findings', arguments: { dealId: TROUBLED, limit: 100 } })))).toBe(0);
    const bridge = json(await plain.callTool({ name: 'get_valuation_bridge', arguments: { dealId: TROUBLED } }));
    expect((bridge['scenarios'] as Body[]).every((scenario) => scenario['confirmedValue'] === undefined)).toBe(true);
    // With the scope (and the lead's role), the cushion is there.
    expect(cushions(json(await wide.callTool({ name: 'get_findings', arguments: { dealId: TROUBLED, limit: 100 } })))).toBeGreaterThan(0);
  });

  it('suggestions (T-084b): only with mcp:propose; filed as PENDING; decided only by a person in the app', async () => {
    const session = await signIn('lead@charlie.example');
    const plain = await mcp((await connect(await registerClient(), session)).access_token);
    expect((await plain.listTools()).tools.map((tool) => tool.name)).not.toContain('propose_term');
    const proposeTokens = await connect(await registerClient(), session, 'mcp:read mcp:propose');
    expect(proposeTokens.scope.split(' ').sort()).toEqual(['mcp:propose', 'mcp:read']);
    const client = await mcp(proposeTokens.access_token);
    const tools = (await client.listTools()).tools;
    for (const name of ['propose_term', 'draft_document_requests', 'list_my_proposals', 'export_counterparty_view']) expect(tools.map((tool) => tool.name)).toContain(name);
    expect(tools.find((tool) => tool.name === 'propose_term')?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    // No tool decides a suggestion.
    expect(tools.some((tool) => /approve|decide|accept/i.test(tool.name))).toBe(false);

    const priced = (await db.owner.query(`SELECT id FROM findings WHERE deal_id = $1 AND status = 'ACCEPTED' AND direction = -1 AND priced_risk_type IS NOT NULL LIMIT 1`, [TROUBLED])).rows[0] as { id: string };
    const unpriced = (await db.owner.query(`SELECT id FROM findings WHERE deal_id = $1 AND (status <> 'ACCEPTED' OR priced_risk_type IS NULL) LIMIT 1`, [TROUBLED])).rows[0] as { id: string };

    // Only an accepted, priced risk can become a term, and the app hears why not.
    const refused = await client.callTool({ name: 'propose_term', arguments: { dealId: TROUBLED, findingId: unpriced.id, lever: 'ESCROW', rationale: 'Synthetic.' } });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.content)).toContain('accepted risk');

    // The amount is never the client's: an amount argument is not part of the suggestion.
    const filed = await client.callTool({ name: 'propose_term', arguments: { dealId: TROUBLED, findingId: priced.id, lever: 'INDEMNITY', rationale: 'Indemnity fits a known, bounded exposure (synthetic).', amount: '1' } });
    expect(filed.isError, JSON.stringify(filed.content)).toBeFalsy();
    const termId = json(filed)['id'] as string;
    expect(json(filed)).toMatchObject({ status: 'PENDING' });
    const stored = (await db.owner.query(`SELECT payload, client_id, status FROM agent_proposals WHERE id = $1`, [termId])).rows[0] as { payload: Body; status: string };
    expect(stored.payload).toEqual({ findingId: priced.id, lever: 'INDEMNITY' });
    // Filing changed nothing on the pact.
    expect((await db.owner.query(`SELECT count(*)::int AS n FROM term_proposals WHERE deal_id = $1`, [TROUBLED])).rows[0]).toEqual({ n: 0 });

    // The approver sees the engine's amount: the priced risk's midpoint (150,000–300,000).
    const queue = await call('GET', `/v1/deals/${TROUBLED}/agent-proposals?status=PENDING`, undefined, session);
    expect(queue.status).toBe(200);
    expect((queue.body['items'] as Body[]).find((item) => item['id'] === termId)).toMatchObject({ kind: 'TERM', clientName: 'A connected app', detail: { lever: 'INDEMNITY', amount: { amount: '225000.00', currency: 'USD' } } });

    // An MCP token cannot reach the decision.
    expect((await call('POST', `/v1/deals/${TROUBLED}/agent-proposals/${termId}/decision`, { decision: 'APPROVE' }, proposeTokens.access_token)).status).toBe(401);

    // Approval with no draft terms fails, with a friendly reason, and can be retried.
    const failed = await call('POST', `/v1/deals/${TROUBLED}/agent-proposals/${termId}/decision`, { decision: 'APPROVE' }, session);
    expect(failed.status).toBe(200);
    expect(failed.body).toMatchObject({ status: 'FAILED', problem: expect.stringContaining('Draft terms') });

    // Draft terms the app's way. That finding is now on the draft, so approving it fails with the reason.
    const evaluation = await call('POST', `/v1/deals/${TROUBLED}/pricing/evaluations`, { persona: 'VALUE_INVESTOR' }, session);
    expect(evaluation.status, JSON.stringify(evaluation.body)).toBe(201);
    const evaluationId = (evaluation.body['evaluations'] as { id: string; persona: string }[]).find((entry) => entry.persona === 'VALUE_INVESTOR')!.id;
    expect((await call('POST', `/v1/deals/${TROUBLED}/pricing/evaluations/${evaluationId}/adopt`, undefined, session)).status).toBe(201);
    expect((await call('POST', `/v1/deals/${TROUBLED}/pricing/terms`, undefined, session)).status).toBe(201);
    expect((await call('POST', `/v1/deals/${TROUBLED}/agent-proposals/${termId}/decision`, { decision: 'APPROVE' }, session)).body).toMatchObject({ status: 'FAILED', problem: expect.stringContaining('already on the draft terms') });

    // A second accepted priced risk (150,000–300,000 USD), not yet on the terms: approval adds it at the engine's midpoint.
    const later = newId();
    await db.owner.query(`CREATE TEMP TABLE later_finding AS SELECT * FROM findings WHERE id = $1`, [priced.id]);
    await db.owner.query(`UPDATE later_finding SET id = $1, fingerprint = $2, title = 'Synthetic later risk'`, [later, `synthetic-later-${later}`]);
    await db.owner.query(`INSERT INTO findings SELECT * FROM later_finding`);
    await db.owner.query(`DROP TABLE later_finding`);
    const laterProposal = json(await client.callTool({ name: 'propose_term', arguments: { dealId: TROUBLED, findingId: later, lever: 'INDEMNITY', rationale: 'Bounded exposure (synthetic).' } }))['id'] as string;
    const approved = await call('POST', `/v1/deals/${TROUBLED}/agent-proposals/${laterProposal}/decision`, { decision: 'APPROVE', note: 'Agreed (synthetic).' }, session);
    expect(approved.body).toMatchObject({ status: 'APPROVED', problem: null, decisionNote: 'Agreed (synthetic).' });
    expect((await db.owner.query(`SELECT lever, amount::text AS amount, currency FROM term_proposals WHERE deal_id = $1 AND finding_id = $2`, [TROUBLED, later])).rows).toEqual([{ lever: 'INDEMNITY', amount: '225000.00', currency: 'USD' }]);
    // The first suggestion can still be rejected, with a note.
    expect((await call('POST', `/v1/deals/${TROUBLED}/agent-proposals/${termId}/decision`, { decision: 'REJECT', note: 'Already covered (synthetic).' }, session)).body).toMatchObject({ status: 'REJECTED' });
    // Decided once: a second decision is refused.
    expect((await call('POST', `/v1/deals/${TROUBLED}/agent-proposals/${laterProposal}/decision`, { decision: 'REJECT' }, session)).status).toBe(422);

    // A document request: the missing categories by default; the seller sees it only once approved.
    const requestsBefore = (await db.owner.query(`SELECT count(*)::int AS n FROM document_requests WHERE deal_id = $1`, [TROUBLED])).rows[0] as { n: number };
    const drafted = await client.callTool({ name: 'draft_document_requests', arguments: { dealId: TROUBLED, rationale: 'The checklist shows gaps (synthetic).' } });
    expect(drafted.isError, JSON.stringify(drafted.content)).toBeFalsy();
    const requestId = json(drafted)['id'] as string;
    expect((await db.owner.query(`SELECT count(*)::int AS n FROM document_requests WHERE deal_id = $1`, [TROUBLED])).rows[0]).toEqual(requestsBefore);
    const unknown = await client.callTool({ name: 'draft_document_requests', arguments: { dealId: TROUBLED, items: ['NOT_A_CATEGORY'], rationale: 'Synthetic.' } });
    expect(unknown.isError).toBe(true);
    expect(JSON.stringify(unknown.content)).toContain('NOT_A_CATEGORY');
    expect((await call('POST', `/v1/deals/${TROUBLED}/agent-proposals/${requestId}/decision`, { decision: 'APPROVE' }, session)).body).toMatchObject({ status: 'APPROVED' });
    expect((await db.owner.query(`SELECT count(*)::int AS n FROM document_requests WHERE deal_id = $1`, [TROUBLED])).rows[0]).toEqual({ n: requestsBefore.n + 1 });

    // The app reads what became of its suggestions.
    const mine = json(await client.callTool({ name: 'list_my_proposals', arguments: { dealId: TROUBLED } }))['items'] as Body[];
    expect(mine.find((item) => item['id'] === laterProposal)).toMatchObject({ status: 'APPROVED', decisionNote: 'Agreed (synthetic).' });
    expect(mine.find((item) => item['id'] === termId)).toMatchObject({ status: 'REJECTED', decisionNote: 'Already covered (synthetic).' });

    // The counterparty view: what the seller sees, never buyer analysis.
    const view = await client.callTool({ name: 'export_counterparty_view', arguments: { dealId: TROUBLED } });
    expect(view.isError, JSON.stringify(view.content)).toBeFalsy();
    expect(json(view)).toMatchObject({ audience: 'SELLER' });
    const exported = JSON.stringify(json(view));
    expect(exported).not.toMatch(/"findings"|valueConfirmation|confirmedValue|"evaluations"/);

    const audited = (await db.owner.query(`SELECT action FROM audit_events WHERE deal_id = $1 AND action LIKE 'agent_proposal.%'`, [TROUBLED])).rows.map((row) => (row as { action: string }).action);
    for (const action of ['agent_proposal.created', 'agent_proposal.failed', 'agent_proposal.approved', 'agent_proposal.rejected']) expect(audited).toContain(action);
  });

  it('suggestions (T-084b): another organization and a counterparty can neither file nor see them', async () => {
    const elsewhere = await mcp((await connect(await registerClient(), await signIn('lead@elsewhere.example'), 'mcp:read mcp:propose')).access_token);
    const priced = (await db.owner.query(`SELECT id FROM findings WHERE deal_id = $1 AND status = 'ACCEPTED' AND direction = -1 AND priced_risk_type IS NOT NULL LIMIT 1`, [TROUBLED])).rows[0] as { id: string };
    for (const [name, args] of [
      ['propose_term', { dealId: TROUBLED, findingId: priced.id, lever: 'ESCROW', rationale: 'Synthetic.' }],
      ['draft_document_requests', { dealId: TROUBLED, rationale: 'Synthetic.' }],
      ['list_my_proposals', { dealId: TROUBLED }],
      ['export_counterparty_view', { dealId: TROUBLED }],
    ] as const) {
      expect((await elsewhere.callTool({ name, arguments: args })).isError, name).toBe(true);
    }
    const seller = await mcp((await connect(await registerClient(), await signIn('seller@charlie-target.example'), 'mcp:read mcp:propose')).access_token);
    expect((await seller.callTool({ name: 'propose_term', arguments: { dealId: TROUBLED, findingId: priced.id, lever: 'ESCROW', rationale: 'Synthetic.' } })).isError).toBe(true);
    expect((await call('GET', `/v1/deals/${TROUBLED}/agent-proposals`, undefined, await signIn('seller@charlie-target.example'))).status).toBe(403);
  });

  it('a pact past its live period takes no suggestions, and still answers reads (T-087b)', async () => {
    const session = await signIn('lead@charlie.example');
    const client = await mcp((await connect(await registerClient(), session, 'mcp:read mcp:propose')).access_token);
    const priced = (await db.owner.query(`SELECT id FROM findings WHERE deal_id = $1 AND status = 'ACCEPTED' AND priced_risk_type IS NOT NULL LIMIT 1`, [TROUBLED])).rows[0] as { id: string };
    await db.owner.query(`UPDATE deals SET live_until = now() - interval '1 day' WHERE id = $1`, [TROUBLED]);
    try {
      const refused = await client.callTool({ name: 'propose_term', arguments: { dealId: TROUBLED, findingId: priced.id, lever: 'ESCROW', rationale: 'Synthetic.' } });
      expect(refused.isError).toBe(true);
      expect(JSON.stringify(refused.content)).toContain('read-only');
      expect((await client.callTool({ name: 'get_deal_summary', arguments: { dealId: TROUBLED } })).isError).toBeFalsy();
      expect((await db.owner.query(`SELECT count(*)::int AS n FROM audit_events WHERE deal_id = $1 AND action = 'mcp.write_after_live_period' AND outcome = 'DENIED'`, [TROUBLED])).rows[0]).toEqual({ n: 1 });
    } finally {
      await db.owner.query(`UPDATE deals SET live_until = NULL WHERE id = $1`, [TROUBLED]);
    }
  });

  describe('submit_evidence (T-084): candidate evidence from an external agent', () => {
    const suffix = newId().slice(-12);
    const line = (id: string, extra: Record<string, string | null> = {}) => ({ line_id: `agent-${suffix}-${id}`, customer_id: 'cus_agent', currency: 'USD', amount: '1200.50', interval: 'month', created: '2026-10-01', ...extra });
    const submit = (client: Client, args: Body) => client.callTool({ name: 'submit_evidence', arguments: { dealId: TROUBLED, ...args } });
    const text = (result: unknown) => JSON.stringify((result as { content?: unknown }).content);
    const count = async (sql: string, params: unknown[]) => ((await db.owner.query(sql, params)).rows[0] as { n: number }).n;
    async function member(role: string, label: string) {
      const user = newId();
      const email = `${label}-${suffix}@charlie.example`;
      await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, $3, $4)`, [user, `pactlab|${user}`, `${label} (synthetic)`, email]);
      await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'MEMBER')`, [newId(), CHARLIE, user]);
      await db.owner.query(`INSERT INTO deal_memberships (id, organization_id, deal_id, user_id, role) VALUES ($1, $2, $3, $4, $5)`, [newId(), CHARLIE, TROUBLED, user, role]);
      return { user, email };
    }
    const audits = async (clientId: string) =>
      (await db.owner.query(`SELECT organization_id::text, deal_id::text, outcome::text, target_id FROM audit_events WHERE action = 'evidence.submitted' AND target_id LIKE $1 ORDER BY occurred_at`, [`%${clientId}`])).rows as { organization_id: string; deal_id: string | null; outcome: string; target_id: string }[];

    it('only with mcp:propose; a valid record lands as level-2 evidence, labelled with the person and the client, and drafts nothing', async () => {
      const session = await signIn('lead@charlie.example');
      expect((await (await mcp((await connect(await registerClient(), session)).access_token)).listTools()).tools.map((tool) => tool.name)).not.toContain('submit_evidence');
      const client = await mcp((await connect(CIMD, session, 'mcp:read mcp:propose')).access_token);
      expect((await client.listTools()).tools.find((tool) => tool.name === 'submit_evidence')?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });

      const findingsBefore = await count(`SELECT count(*)::int AS n FROM findings WHERE deal_id = $1`, [TROUBLED]);
      const result = await submit(client, { evidenceType: 'billing.invoice_line', payload: line('1'), citation: { url: 'https://billing.example/invoices/1', quote: 'Line 1: 1,200.50 USD (synthetic)' } });
      expect(result.isError, text(result)).toBeFalsy();
      const body = json(result);
      expect(body).toMatchObject({ evidenceType: 'billing.invoice_line', recordId: `agent-${suffix}-1`, outcome: 'CREATED', trustLevel: 2, visibility: 'BUYER_ONLY' });
      expect(body['label']).toMatch(/^Submitted through MCP by .+ via claude\.example$/);

      const stored = (await db.owner.query(
        `SELECT e.source_system, e.canonical, c.provider, c.display_name, c.config, c.mode::text AS mode FROM evidence_items e JOIN connections c ON c.id = e.connection_id WHERE e.id = $1`,
        [body['evidenceId']],
      )).rows[0] as { source_system: string; canonical: Body; provider: string; display_name: string; config: Body; mode: string };
      expect(stored).toMatchObject({ source_system: 'mcp-agent', provider: 'external-agent', display_name: body['label'], mode: 'LIVE', config: { kind: 'external_agent', clientId: CIMD, trustLevel: 2, documentary: false } });
      expect(stored.canonical).toMatchObject({ amount: '1200.5', currency: 'USD', citation_url: 'https://billing.example/invoices/1' });

      // It appears in the pact's Evidence view, with its lineage back to the client.
      const listed = await call('GET', `/v1/deals/${TROUBLED}/evidence?recordId=agent-${suffix}-1`, undefined, session);
      expect(listed.status).toBe(200);
      expect((listed.body['items'] as Body[]).map((item) => item['id'])).toEqual([body['evidenceId']]);
      const lineage = await call('GET', `/v1/deals/${TROUBLED}/evidence/${body['evidenceId'] as string}/lineage`, undefined, session);
      expect(lineage.body).toMatchObject({ connection: { provider: 'external-agent', displayName: body['label'] }, citations: [{ locator: { kind: 'provider_record', system: 'mcp-agent', site: 'claude.example' } }] });

      // The same record again stores nothing new; one connection per client and person.
      const again = json(await submit(client, { evidenceType: 'billing.invoice_line', payload: line('1'), citation: { url: 'https://billing.example/invoices/1', quote: 'Line 1: 1,200.50 USD (synthetic)' } }));
      expect(again).toMatchObject({ outcome: 'UNCHANGED', evidenceId: body['evidenceId'] });
      expect(await count(`SELECT count(*)::int AS n FROM connections WHERE deal_id = $1 AND provider = 'external-agent' AND config->>'clientId' = $2`, [TROUBLED, CIMD])).toBe(1);

      // Never a finding by itself.
      expect(await count(`SELECT count(*)::int AS n FROM findings WHERE deal_id = $1`, [TROUBLED])).toBe(findingsBefore);

      // Audited with the client and the outcome; no payload.
      const audited = await audits(CIMD);
      expect(audited.map((row) => row.target_id)).toEqual(expect.arrayContaining([`billing.invoice_line · CREATED · ${CIMD}`, `billing.invoice_line · UNCHANGED · ${CIMD}`]));
      expect(JSON.stringify(audited)).not.toContain('1200');
      expect(await count(`SELECT count(*)::int AS n FROM audit_events WHERE action = 'mcp.tool_called' AND target_id = $1`, [`submit_evidence · ${CIMD}`])).toBeGreaterThanOrEqual(2);
    });

    it('refuses unregistered and unknown types, people data, source code and oversized payloads — each audited', async () => {
      const client = await mcp((await connect(CIMD, await signIn('lead@charlie.example'), 'mcp:read mcp:propose')).access_token);
      const before = await count(`SELECT count(*)::int AS n FROM evidence_items WHERE deal_id = $1`, [TROUBLED]);
      const cases: [Body, RegExp, string][] = [
        // A real import type with no registered valuation direction: it could never produce a finding.
        [{ evidenceType: 'multifamily.unit', payload: { unit_id: `agent-${suffix}` } }, /no registered valuation direction/, 'NOT_REGISTERED'],
        [{ evidenceType: 'made.up', payload: { id: '1' } }, /not an evidence type/, 'UNKNOWN_EVIDENCE_TYPE'],
        [{ evidenceType: 'services.headcount_month', payload: { month: '2026-10' } }, /describes people/, 'PEOPLE_DATA'],
        [{ evidenceType: 'billing.invoice_line', payload: line('2', { customer_name: 'jane.doe@acme.example' }) }, /contact details/, 'PEOPLE_DATA'],
        [{ evidenceType: 'billing.invoice_line', payload: { ...line('3'), salary: '90000' } }, /Not a field|pay data/, 'INVALID_PAYLOAD'],
        [{ evidenceType: 'billing.invoice_line', payload: line('4'), citation: { document: 'billing.ts', quote: 'function bill(customer) { return charge(customer); }' } }, /source code/, 'SOURCE_CODE'],
        [{ evidenceType: 'billing.invoice_line', payload: line('5', { customer_id: 'x'.repeat(600) }) }, /payload/, 'INVALID_INPUT'],
        [{ evidenceType: 'billing.invoice_line', payload: line('6', { amount: 'a lot' }) }, /could not be read/, 'INVALID_PAYLOAD'],
      ];
      for (const [args, message, code] of cases) {
        const result = await submit(client, args);
        expect(result.isError, `${code}: ${text(result)}`).toBe(true);
        expect(text(result), code).toMatch(message);
      }
      expect(await count(`SELECT count(*)::int AS n FROM evidence_items WHERE deal_id = $1`, [TROUBLED])).toBe(before);
      const outcomes = (await audits(CIMD)).filter((row) => row.outcome === 'FAILED').map((row) => row.target_id.split(' · ')[1]);
      for (const code of ['NOT_REGISTERED', 'UNKNOWN_EVIDENCE_TYPE', 'PEOPLE_DATA', 'SOURCE_CODE', 'INVALID_INPUT', 'INVALID_PAYLOAD']) expect(outcomes, code).toContain(code);
    });

    it('authorization: no draft access and another organization are refused; a seller contributor submits to the seller side only', async () => {
      const viewer = await member('VIEWER', 'agent-viewer');
      const viewerClient = await registerClient();
      const denied = await submit(await mcp((await connect(viewerClient, await signIn(viewer.email), 'mcp:read mcp:propose')).access_token), { evidenceType: 'billing.invoice_line', payload: line('7') });
      expect(denied.isError).toBe(true);
      expect(text(denied)).toContain('Not found, or not available to you.');
      expect(await count(`SELECT count(*)::int AS n FROM audit_events WHERE action = 'evidence.submitted' AND actor_user_id = $1 AND outcome = 'DENIED' AND deal_id = $2`, [viewer.user, TROUBLED])).toBe(1);

      const other = newId();
      const outsider = newId();
      const outsiderEmail = `agent-outsider-${suffix}@elsewhere.example`;
      await db.owner.query(`INSERT INTO organizations (id, name, slug, auth_method, updated_at) VALUES ($1, 'Agent elsewhere (synthetic)', $2, 'EMAIL_CODE', now())`, [other, `agent-elsewhere-${suffix}`]);
      await db.owner.query(`INSERT INTO organization_flags (organization_id, mcp_enabled) VALUES ($1, true)`, [other]);
      await db.owner.query(`INSERT INTO users (id, auth0_subject, display_name, email) VALUES ($1, $2, 'Outsider (synthetic)', $3)`, [outsider, `pactlab|${outsider}`, outsiderEmail]);
      await db.owner.query(`INSERT INTO organization_memberships (id, organization_id, user_id, role) VALUES ($1, $2, $3, 'ORG_OWNER')`, [newId(), other, outsider]);
      const elsewhereClient = await registerClient();
      const foreign = await submit(await mcp((await connect(elsewhereClient, await signIn(outsiderEmail), 'mcp:read mcp:propose')).access_token), { evidenceType: 'billing.invoice_line', payload: line('8') });
      expect(foreign.isError).toBe(true);
      // Audited in the caller's own organization, never on the other's pact.
      expect(await audits(elsewhereClient)).toEqual([expect.objectContaining({ organization_id: other, deal_id: null, outcome: 'DENIED' })]);

      const sellerClient = await registerClient();
      const contributor = await member('TARGET_CONTRIBUTOR', 'agent-seller');
      const seller = await mcp((await connect(sellerClient, await signIn(contributor.email), 'mcp:read mcp:propose')).access_token);
      const submitted = await submit(seller, { evidenceType: 'billing.invoice_line', payload: line('9') });
      expect(submitted.isError, text(submitted)).toBeFalsy();
      expect(json(submitted)).toMatchObject({ visibility: 'SHARED', label: expect.stringContaining('agent-seller (synthetic)') });
      expect(await count(`SELECT count(*)::int AS n FROM evidence_items WHERE deal_id = $1 AND source_record_id LIKE $2`, [TROUBLED, `agent-${suffix}-%`])).toBe(2);
      expect(await count(`SELECT count(*)::int AS n FROM evidence_items WHERE deal_id = $1 AND source_record_id = $2 AND visibility = 'SHARED'`, [TROUBLED, `agent-${suffix}-9`])).toBe(1);
    });

    it('rate limits per person and per pact', async () => {
      const analyst = await member('ANALYST', 'agent-analyst');
      const client = await mcp((await connect(await registerClient(), await signIn(analyst.email), 'mcp:read mcp:propose')).access_token);
      const first = await submit(client, { evidenceType: 'billing.invoice_line', payload: line('10') });
      expect(first.isError, text(first)).toBeFalsy();
      const connection = ((await db.owner.query(`SELECT id::text FROM connections WHERE deal_id = $1 AND provider = 'external-agent' AND created_by = $2`, [TROUBLED, analyst.user])).rows[0] as { id: string }).id;
      // Earlier submissions in the window, as their sync runs record them.
      const fill = (n: number, by: string) =>
        db.owner.query(
          `INSERT INTO sync_runs (id, organization_id, deal_id, connection_id, connector_version, idempotency_key, status, requested_by, correlation_id)
           SELECT gen_random_uuid(), $1, $2, $3, 'external-agent-1', 'agent-fill-' || gen_random_uuid(), 'SUCCEEDED', $4, 'fill' FROM generate_series(1, $5)`,
          [CHARLIE, TROUBLED, connection, by, n],
        );
      const age = () => db.owner.query(`UPDATE sync_runs SET created_at = now() - interval '2 hours' WHERE connection_id = $1`, [connection]);
      try {
        await fill(59, analyst.user);
        const person = await submit(client, { evidenceType: 'billing.invoice_line', payload: line('11') });
        expect(person.isError).toBe(true);
        expect(text(person)).toContain('Too many submissions from you');
        await age();
        await fill(199, newId());
        const deal = await submit(client, { evidenceType: 'billing.invoice_line', payload: line('12') });
        expect(deal.isError).toBe(true);
        expect(text(deal)).toContain('Too many submissions on this pact');
        expect(await count(`SELECT count(*)::int AS n FROM audit_events WHERE action = 'evidence.submitted' AND actor_user_id = $1 AND target_id LIKE '%RATE_LIMITED%'`, [analyst.user])).toBe(2);
      } finally {
        await age();
      }
    });
  });

  it('switching MCP off gives 403; disconnecting in Settings ends access (401)', async () => {
    const session = await signIn('lead@charlie.example');
    const tokens = await connect(await registerClient(), session);
    const listed = await call('GET', '/v1/me/connected-apps', undefined, session);
    expect((listed.body['apps'] as unknown[]).length).toBeGreaterThan(0);
    await db.owner.query(`UPDATE organization_flags SET mcp_enabled = false WHERE organization_id = $1`, [CHARLIE]);
    const off = await call('POST', '/v1/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, tokens.access_token);
    expect(off.status).toBe(403);
    expect(String(off.headers['www-authenticate'])).toContain('error="insufficient_scope"');
    await db.owner.query(`UPDATE organization_flags SET mcp_enabled = true WHERE organization_id = $1`, [CHARLIE]);
    const apps = (await call('GET', '/v1/me/connected-apps', undefined, session)).body['apps'] as { id: string }[];
    for (const app of apps) await call('DELETE', `/v1/me/connected-apps/${app.id}`, undefined, session);
    expect((await call('POST', '/v1/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, tokens.access_token)).status).toBe(401);
  });
});
