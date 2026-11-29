import { HttpException, HttpStatus, Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { VALUATION_DIRECTION_MAP } from '@pactlab/connectors';
import { submitEvidenceInputSchema, type SubmitEvidenceResult } from '@pactlab/contracts';
import { appendAuditEvent, connections, evidenceContentHash, executeSyncRun, oauth, sha256Hex, syncRuns, withTenant, type AuditOutcome, type PrismaClient } from '@pactlab/db';
import {
  EXTERNAL_AGENT_PROVIDER,
  isBuyerSideRole,
  normalizeSubmission,
  permissionsForDealRole,
  submissionDefinition,
  submittedEvidenceLabel,
  SUBMITTED_EVIDENCE_TRUST_LEVEL,
  type DealRole,
  type NormalizedEvidence,
  type TenantContext,
} from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
import { PRISMA } from '../tokens';

/** Who submits: the person (from the tenant) and the MCP client their token was issued to. */
export interface SubmittingClient {
  readonly clientId: string;
}

/** Submissions in the last hour, per person (all their pacts) and per pact (everyone's). */
export const SUBMISSION_RATE_LIMITS = { perPersonPerHour: 60, perDealPerHour: 200 } as const;
const HOUR_MS = 60 * 60 * 1000;
const CONNECTOR_VERSION = 'external-agent-1';

/**
 * Drafting on the pact: a buyer-side member with write access. A seller contributor supplies
 * evidence to the seller side, as with its own connections; bidders and investors do not.
 */
const canSubmit = (role: DealRole) => permissionsForDealRole(role).has('DEAL_WRITE') || role === 'TARGET_CONTRIBUTOR';

const refused = (code: string, message: string) => new UnprocessableEntityException({ code, message });

/**
 * Candidate evidence from an external agent (T-084 `submit_evidence`). The MCP tool only passes the
 * arguments through; this service validates them against the shared contract, reads the payload with
 * the evidence type's own import schema, refuses any type without a `VALUATION_DIRECTION_MAP` entry,
 * and ingests the record through the sync engine like any source: versioned, cited, with lineage. Each
 * client and person submits through a connection of their own, labelled with both, at trust level 2.
 * Nothing here drafts or accepts a finding: the record only feeds the checks a person runs and decides.
 * Every submission is audited with the client and its outcome; the payload never is.
 */
@Injectable()
export class AgentEvidenceService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
  ) {}

  async submit(tenant: TenantContext, args: unknown, client: SubmittingClient, requestId: string): Promise<SubmitEvidenceResult> {
    const parsed = submitEvidenceInputSchema.safeParse(args);
    const claimedDeal = typeof (args as { dealId?: unknown } | null)?.dealId === 'string' ? (args as { dealId: string }).dealId : null;
    const claimedType = typeof (args as { evidenceType?: unknown } | null)?.evidenceType === 'string' ? (args as { evidenceType: string }).evidenceType.slice(0, 100) : '?';
    const dealOf = (id: string | null) => (id && tenant.dealIds.includes(id as never) ? id : null);
    if (!parsed.success) {
      await this.audit(tenant, dealOf(claimedDeal), claimedType, client, 'INVALID_INPUT', 'FAILED', requestId);
      throw refused('INVALID_INPUT', parsed.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`).join('; '));
    }
    const input = parsed.data;
    const deal = dealOf(input.dealId);
    let role: DealRole;
    try {
      // Another organization's pact, or one this person is not on, is not found (and is audited here, in theirs).
      role = await this.access.require(tenant, input.dealId, canSubmit, { action: 'evidence.submitted', requestId });
    } catch (error) {
      if (error instanceof NotFoundException) await this.audit(tenant, null, input.evidenceType, client, 'NOT_FOUND', 'DENIED', requestId);
      throw error;
    }

    const found = submissionDefinition(input.evidenceType);
    if (found.kind === 'refused') {
      await this.audit(tenant, deal, input.evidenceType, client, found.code, 'FAILED', requestId);
      throw refused(found.code, found.message);
    }
    // A type with no reviewed valuation direction can never produce a finding, so it is not taken at all.
    if (!VALUATION_DIRECTION_MAP[input.evidenceType]) {
      await this.audit(tenant, deal, input.evidenceType, client, 'NOT_REGISTERED', 'FAILED', requestId);
      throw refused('NOT_REGISTERED', `"${input.evidenceType}" has no registered valuation direction, so Pactlab does not take it from an agent.`);
    }

    const limited = await this.rateLimited(tenant, input.dealId);
    if (limited) {
      await this.audit(tenant, deal, input.evidenceType, client, 'RATE_LIMITED', 'DENIED', requestId);
      throw new HttpException({ code: 'RATE_LIMITED', message: `Too many submissions ${limited === 'person' ? 'from you' : 'on this pact'} in the last hour. Try again later.` }, HttpStatus.TOO_MANY_REQUESTS);
    }

    const site = clientSite(client.clientId);
    const { baseCurrency, person, clientName } = await withTenant(this.prisma, tenant, async (tx) => {
      const pact = await tx.deal.findFirst({ where: { id: input.dealId }, select: { baseCurrency: true } });
      if (!pact) throw new NotFoundException();
      const me = await tx.user.findUnique({ where: { id: tenant.userId }, select: { displayName: true } });
      return { baseCurrency: pact.baseCurrency, person: me?.displayName ?? '', clientName: site.host ?? null };
    });
    const normalized = normalizeSubmission(found.definition, { payload: input.payload, citation: input.citation }, { pactCurrency: baseCurrency, site: site.host ?? client.clientId });
    if (normalized.kind === 'refused') {
      await this.audit(tenant, deal, input.evidenceType, client, normalized.code, 'FAILED', requestId);
      throw refused(normalized.code, normalized.message);
    }
    const record = normalized.record;
    const label = submittedEvidenceLabel(person, clientName ?? (await this.registeredName(client.clientId)) ?? 'a connected app');
    const visibility = isBuyerSideRole(role) ? 'BUYER_ONLY' : 'SHARED';

    const { connectionId, runId } = await withTenant(this.prisma, tenant, async (tx) => {
      // One connection per pact, client and person (and side, so a seller's submissions stay on the seller side).
      const existing = (await connections.list(tx, input.dealId)).find(
        (row) => row.provider === EXTERNAL_AGENT_PROVIDER && row.createdBy === tenant.userId && row.evidenceVisibility === visibility && (row.config as { clientId?: unknown } | null)?.clientId === client.clientId,
      );
      const connection =
        existing ??
        (await connections.create(tx, {
          organizationId: tenant.organizationId,
          dealId: input.dealId,
          provider: EXTERNAL_AGENT_PROVIDER,
          displayName: label,
          // Not a synthetic fixture: a live record from a person's agent. It holds no credential.
          mode: 'LIVE',
          credentialRef: null,
          config: { kind: 'external_agent', clientId: client.clientId.slice(0, 500), trustLevel: SUBMITTED_EVIDENCE_TRUST_LEVEL, documentary: false },
          evidenceVisibility: visibility,
          createdBy: tenant.userId,
        }));
      if (!existing)
        await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId: input.dealId, actorUserId: tenant.userId, action: 'connection.created', targetType: 'connection', targetId: connection.id, outcome: 'SUCCEEDED', requestId });
      const requested = await syncRuns.request(tx, {
        organizationId: tenant.organizationId,
        dealId: input.dealId,
        connectionId: connection.id,
        connectorVersion: CONNECTOR_VERSION,
        idempotencyKey: `agent-evidence:${requestId}:${sha256Hex(`${connection.id}|${record.sourceRecordId}|${evidenceContentHash(record)}`).slice(0, 32)}`,
        requestedBy: tenant.userId,
        correlationId: requestId,
      });
      return { connectionId: connection.id, runId: requested.run.id };
    });

    const outcome = await executeSyncRun(this.prisma, { organizationId: tenant.organizationId, dealId: input.dealId, requestedBy: tenant.userId, syncRunId: runId }, submittedSource(record), { notifySuccess: false });
    const stored = await withTenant(this.prisma, tenant, (tx) =>
      // void-ok: finds the row this call just wrote, only to return its id to the caller; nothing is read into a figure.
      tx.evidenceItem.findFirst({ where: { dealId: input.dealId, connectionId, sourceRecordId: record.sourceRecordId, contentHash: evidenceContentHash(record) }, select: { id: true } }),
    );
    if (!stored) throw new NotFoundException();
    await this.audit(tenant, input.dealId, input.evidenceType, client, outcome.recordsCreated > 0 ? 'CREATED' : 'UNCHANGED', 'SUCCEEDED', requestId);
    return {
      evidenceId: stored.id,
      evidenceType: record.evidenceType,
      recordId: record.sourceRecordId,
      outcome: outcome.recordsCreated > 0 ? 'CREATED' : 'UNCHANGED',
      trustLevel: SUBMITTED_EVIDENCE_TRUST_LEVEL,
      label,
      visibility,
    };
  }

  /** Counted from the submissions' own sync runs, so every API task sees the same window. */
  private async rateLimited(tenant: TenantContext, dealId: string): Promise<'person' | 'deal' | null> {
    const since = new Date(Date.now() - HOUR_MS);
    return withTenant(this.prisma, tenant, async (tx) => {
      const submissions = { connection: { provider: EXTERNAL_AGENT_PROVIDER }, createdAt: { gte: since } };
      if ((await tx.syncRun.count({ where: { ...submissions, requestedBy: tenant.userId } })) >= SUBMISSION_RATE_LIMITS.perPersonPerHour) return 'person';
      if ((await tx.syncRun.count({ where: { ...submissions, dealId } })) >= SUBMISSION_RATE_LIMITS.perDealPerHour) return 'deal';
      return null;
    });
  }

  /** A dynamically registered client's own name (it is the client's claim, shown as such). */
  private async registeredName(clientId: string): Promise<string | null> {
    // handled: an unknown client reads as "a connected app"
    const registered = await oauth.client(this.prisma, clientId).catch(() => null);
    return registered?.clientName ? registered.clientName.slice(0, 80) : null;
  }

  private async audit(tenant: TenantContext, dealId: string | null, evidenceType: string, client: SubmittingClient, result: string, outcome: AuditOutcome, requestId: string): Promise<void> {
    await withTenant(this.prisma, tenant, (tx) =>
      appendAuditEvent(tx, {
        organizationId: tenant.organizationId,
        dealId,
        actorUserId: tenant.userId,
        action: 'evidence.submitted',
        targetType: 'evidence_submission',
        // Type, result and client: never the payload.
        targetId: `${evidenceType.replaceAll(/[^\w.-]/g, '').slice(0, 60)} · ${result} · ${client.clientId}`.slice(0, 200),
        outcome,
        requestId,
      }),
    );
  }
}

/** A metadata-document client is named by its https URL; its host is what a person reads. */
function clientSite(clientId: string): { host: string | null } {
  return { host: URL.canParse(clientId) ? new URL(clientId).host : null };
}

function submittedSource(record: NormalizedEvidence) {
  return { provider: EXTERNAL_AGENT_PROVIDER, version: CONNECTOR_VERSION, pull: async () => ({ records: [record], issues: [] }) };
}
