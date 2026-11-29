import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, PayloadTooLargeException, ServiceUnavailableException, UnprocessableEntityException, UnsupportedMediaTypeException } from '@nestjs/common';
import {
  noteTermsSchema,
  paymentSchema,
  transferSchema,
  type BurnReserveBody,
  type Page,
  type PageQuery,
  type SeatAdvisorBody,
  type StepEntryBody,
  type StructuringDocumentBody,
  type StructuringEventView,
  type StructuringStepView,
  type StructuringView,
} from '@pactlab/contracts';
import { afterCursor, appendAuditEvent, toPage, withTenant, type Prisma, type PrismaClient, type TransactionClient } from '@pactlab/db';
import {
  isCounterpartyRole,
  mayConfirm,
  newId,
  permissionsForDealRole,
  stepDefinition,
  stepState,
  STRUCTURING_NOTICE,
  STRUCTURING_TRACK_DEFINITIONS,
  STRUCTURING_TRACKS,
  STRUCTURING_VERSION,
  structuringWindow,
  tenantObjectKey,
  type AdvisorCapacity,
  type DealRole,
  type StepEntryKind,
  type StructuringCapacity,
  type StructuringTrack,
  type StructuringWindow,
  type StructuringWindowCause,
  type TenantContext,
} from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
import type { DocumentObjectStore } from '../documents/documents.repository';
import { UploadRejectedError, validateUpload, type MalwareScanner } from '../documents/upload-policy';
import { PRISMA } from '../tokens';
import { sellerOfRecord } from './seller-of-record';

export const STRUCTURING_FILES = Symbol('STRUCTURING_FILES');
export interface StructuringFiles {
  readonly objectStore: DocumentObjectStore;
  readonly scanner: MalwareScanner;
}

interface Party {
  readonly role: DealRole;
  readonly capacity: StructuringCapacity;
  readonly initiatedBy: 'BUYER' | 'SELLER';
  readonly currency: string;
}

/**
 * The seller's party on a pact: its contributors when the buyer holds the pact, its own side when the
 * seller does. Anyone else (the buyer's team, a bidder, an investor) is refused as if nothing were here.
 */
export function isSellerParty(initiatedBy: string, role: DealRole): boolean {
  if (initiatedBy === 'SELLER') return !isCounterpartyRole(role) && permissionsForDealRole(role).has('DEAL_READ');
  return role === 'TARGET_CONTRIBUTOR';
}

const strings = (value: unknown): Record<string, string> | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
};

/**
 * Seller pre-sale structuring readiness (T-122, ADR 0075): the strategy tracks the seller's advisors run,
 * worked as a checklist with evidence and advisor attestations; the structuring window from the pact's
 * own timeline; the CPA's tax-burn reserve, recorded only; and the seller of record once a transfer
 * completes. Pactlab recommends no strategy, computes no tax figure and states no structure is valid.
 * Seller-private: every table is the seller's party's alone under RLS, and the activity is recorded in
 * the seller's own trail (structuring_events), never in the organization's audit log the buyer reads.
 */
@Injectable()
export class StructuringService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(STRUCTURING_FILES) private readonly files: StructuringFiles,
  ) {}

  private async party(tenant: TenantContext, dealId: string, _action: string, requestId: string): Promise<Party> {
    const deal = tenant.dealIds.includes(dealId as never) ? await withTenant(this.prisma, tenant, (tx) => tx.deal.findFirst({ where: { id: dealId }, select: { initiatedBy: true, baseCurrency: true } })) : null;
    if (!deal) throw new NotFoundException();
    // Anyone outside the seller's party is answered as if nothing were here; the denial is audited under a neutral name.
    // handled: refused as not found (404), so the buyer side cannot tell the section exists; anything else is rethrown
    const role = await this.access.require(tenant, dealId, (r: DealRole) => isSellerParty(deal.initiatedBy, r), { action: 'deal.private_section', requestId }).catch((error: unknown) => {
      if (error instanceof ForbiddenException) throw new NotFoundException();
      throw error;
    });
    const seat = await withTenant(this.prisma, tenant, (tx) => tx.structuringAdvisor.findFirst({ where: { dealId, userId: tenant.userId, endedAt: null } }));
    return { role, capacity: (seat?.capacity as AdvisorCapacity | undefined) ?? 'SELLER', initiatedBy: deal.initiatedBy as 'BUYER' | 'SELLER', currency: deal.baseCurrency };
  }

  /** The seller's own trail. Never the organization's audit log, which the buyer organization's owners read. */
  private trail(tx: TransactionClient, tenant: TenantContext, dealId: string, action: string, targetType: string, targetId: string | null, requestId: string, details: Record<string, string | null> | null = null) {
    return tx.structuringEvent.create({
      data: { id: newId(), organizationId: tenant.organizationId, dealId, action: `structuring.${action}`, targetType, targetId, details: (details ?? undefined) as Prisma.InputJsonValue | undefined, actorUserId: tenant.userId, requestId },
    });
  }

  /** When the pact's timeline issued a letter of intent, and when the agreement became binding. */
  private async timeline(tx: TransactionClient, dealId: string) {
    const [letter, deal, signed] = await Promise.all([
      tx.loiVersion.findFirst({ where: { dealId, sentAt: { not: null } }, orderBy: { sentAt: 'asc' }, select: { sentAt: true } }),
      tx.deal.findUnique({ where: { id: dealId }, select: { stage: true, closedAt: true, updatedAt: true } }),
      // bounded: one pact's own records of this kind (tens: a checklist, versions, entries, its sources)
      tx.termSignoff.findMany({ where: { dealId, batch: { agreedAt: { not: null }, declinedAt: null } }, select: { batchId: true, side: true, signedAt: true } }),
    ]);
    const byBatch = new Map<string, { sides: Set<string>; last: Date }>();
    for (const signoff of signed) {
      const entry = byBatch.get(signoff.batchId) ?? { sides: new Set<string>(), last: signoff.signedAt };
      entry.sides.add(signoff.side);
      if (signoff.signedAt > entry.last) entry.last = signoff.signedAt;
      byBatch.set(signoff.batchId, entry);
    }
    const bothSigned = [...byBatch.values()].filter((entry) => entry.sides.has('BUYER') && entry.sides.has('SELLER')).map((entry) => entry.last.getTime());
    const binding =
      bothSigned.length > 0 ? new Date(Math.min(...bothSigned)) : deal?.closedAt ? deal.closedAt : deal && (deal.stage === 'SIGNED' || deal.stage === 'CLOSED') ? deal.updatedAt : null;
    return { loiIssuedAt: letter?.sentAt?.toISOString() ?? null, bindingAgreementAt: binding?.toISOString() ?? null };
  }

  /** The window as the timeline puts it; a change since the last one recorded is logged in the seller's trail. */
  private async window(tx: TransactionClient, tenant: TenantContext, dealId: string, requestId: string) {
    const timeline = await this.timeline(tx, dealId);
    const state = structuringWindow(timeline);
    // bounded: one pact's own records of this kind (tens: a checklist, versions, entries, its sources)
    const logged = await tx.structuringEvent.findMany({ where: { dealId, action: 'structuring.window_changed' }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] });
    const last = strings(logged.at(-1)?.details);
    if (last?.['to'] !== state.window) {
      const row = await this.trail(tx, tenant, dealId, 'window_changed', 'deal', dealId, requestId, { from: last?.['to'] ?? null, to: state.window, cause: state.cause, effectiveAt: state.since });
      logged.push(row);
    }
    return {
      timeline,
      view: {
        ...state,
        changes: logged.map((row) => {
          const details = strings(row.details) ?? {};
          return {
            from: (details['from'] as StructuringWindow | undefined) ?? null,
            to: details['to'] as StructuringWindow,
            cause: details['cause'] as StructuringWindowCause,
            effectiveAt: details['effectiveAt'] ?? null,
            recordedAt: row.occurredAt.toISOString(),
          };
        }),
      },
    };
  }

  private async names(tx: TransactionClient, ids: readonly (string | null | undefined)[]) {
    const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    // bounded: the ids just above (one page, or the few people and records it names)
    return new Map((await tx.user.findMany({ where: { id: { in: wanted } }, select: { id: true, displayName: true } })).map((user) => [user.id, user.displayName]));
  }

  /** The seller's party on this pact, by membership: who can take an advisor seat. */
  private async partyMembers(tx: TransactionClient, dealId: string, initiatedBy: 'BUYER' | 'SELLER') {
    // bounded: the people on one pact (a handful a side)
    const members = await tx.dealMembership.findMany({ where: { dealId, status: 'ACTIVE' }, select: { userId: true, role: true } });
    return members.filter((member) => isSellerParty(initiatedBy, member.role as DealRole)).map((member) => member.userId);
  }

  async view(tenant: TenantContext, dealId: string, requestId: string): Promise<StructuringView> {
    const party = await this.party(tenant, dealId, 'structuring.viewed', requestId);
    return withTenant(this.prisma, tenant, async (tx) => {
      const window = await this.window(tx, tenant, dealId, requestId);
      const [tracks, entries, documents, advisors, reserve, record, members] = await Promise.all([
        // bounded: one pact's own records of this kind (tens: a checklist, versions, entries, its sources)
        tx.structuringTrack.findMany({ where: { dealId } }),
        // bounded: one pact's structuring checklist (under twenty steps, note payments monthly at most)
        tx.structuringEntry.findMany({ where: { dealId }, orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }] }),
        // bounded: one pact's structuring checklist (a few documents a step)
        tx.structuringDocument.findMany({ where: { dealId }, orderBy: [{ uploadedAt: 'asc' }, { id: 'asc' }] }),
        // bounded: the advisor seats on one pact (two, and their history)
        tx.structuringAdvisor.findMany({ where: { dealId, endedAt: null }, orderBy: { designatedAt: 'asc' } }),
        tx.structuringBurnReserve.findFirst({ where: { dealId }, orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }] }),
        sellerOfRecord(tx, dealId),
        this.partyMembers(tx, dealId, party.initiatedBy),
      ]);
      const names = await this.names(tx, [...tracks.map((row) => row.openedBy), ...entries.map((row) => row.recordedBy), ...documents.map((row) => row.uploadedBy), ...advisors.map((row) => row.userId), reserve?.recordedBy, ...members]);
      const name = (id: string) => names.get(id) ?? 'a team member';
      const seated = new Set(advisors.map((row) => row.userId));
      return {
        notice: STRUCTURING_NOTICE,
        version: STRUCTURING_VERSION,
        me: { capacity: party.capacity },
        window: window.view,
        tracks: STRUCTURING_TRACKS.map((key) => {
          const opened = tracks.find((row) => row.track === key);
          const definition = STRUCTURING_TRACK_DEFINITIONS[key];
          return {
            key,
            primary: definition.primary,
            opened: opened ? { at: opened.openedAt.toISOString(), by: name(opened.openedBy) } : null,
            steps: opened
              ? definition.steps.map((step): StructuringStepView => {
                  const own = entries.filter((row) => row.track === key && row.step === step.key);
                  const state = stepState(step, own.map((row) => ({ id: row.id, kind: row.kind as StepEntryKind, capacity: row.capacity as StructuringCapacity, recordedAt: row.recordedAt.toISOString() })), window.timeline.loiIssuedAt);
                  const lastDone = own.filter((row) => row.kind === 'DONE').at(-1);
                  return {
                    key: step.key,
                    owner: step.owner,
                    confirmer: step.confirmer,
                    evidence: step.evidence,
                    record: step.record,
                    beforeLoi: Boolean('beforeLoi' in step && step.beforeLoi),
                    done: state.done,
                    doneAt: state.doneAt,
                    confirmed: state.confirmed,
                    lateForWindow: state.lateForWindow,
                    details: state.done ? strings(lastDone?.details) : null,
                    entries: own.map((row) => ({ id: row.id, kind: row.kind as StepEntryKind, capacity: row.capacity as StructuringCapacity, by: name(row.recordedBy), at: row.recordedAt.toISOString(), note: row.note, details: strings(row.details), documentId: row.documentId })),
                    documents: documents.filter((row) => row.track === key && row.step === step.key).map((row) => ({ id: row.id, fileName: row.fileName, byteSize: row.byteSize, uploadedBy: name(row.uploadedBy), uploadedAt: row.uploadedAt.toISOString() })),
                    canConfirm: state.done && !state.confirmed && mayConfirm(step, party.capacity),
                  };
                })
              : [],
          };
        }),
        advisors: advisors.map((row) => ({ id: row.id, userId: row.userId, name: name(row.userId), capacity: row.capacity as AdvisorCapacity, designatedAt: row.designatedAt.toISOString() })),
        candidates: members.filter((userId) => userId !== tenant.userId && !seated.has(userId)).map((userId) => ({ userId, name: name(userId) })),
        burnReserve: reserve ? { amount: reserve.amount.toFixed(2), currency: reserve.currency, note: reserve.note, by: name(reserve.recordedBy), capacity: reserve.capacity as StructuringCapacity, at: reserve.recordedAt.toISOString() } : null,
        sellerOfRecord: record,
        pactCurrency: party.currency,
        canEdit: true,
        canSeat: party.capacity === 'SELLER',
      };
    });
  }

  async openTrack(tenant: TenantContext, dealId: string, track: StructuringTrack, requestId: string) {
    await this.party(tenant, dealId, 'structuring.track_opened', requestId);
    await withTenant(this.prisma, tenant, async (tx) => {
      if (await tx.structuringTrack.findFirst({ where: { dealId, track }, select: { id: true } })) throw new UnprocessableEntityException({ code: 'TRACK_OPEN' });
      const id = newId();
      await tx.structuringTrack.create({ data: { id, organizationId: tenant.organizationId, dealId, track, openedBy: tenant.userId } });
      await this.trail(tx, tenant, dealId, 'track_opened', 'structuring_track', id, requestId, { track });
    });
    return this.view(tenant, dealId, requestId);
  }

  private requireStep(track: StructuringTrack, step: string) {
    const definition = stepDefinition(track, step);
    if (!definition) throw new NotFoundException();
    return definition;
  }

  /** What a step's "done" (or a payment) records, by the step's kind of record. Anything else is refused. */
  private details(record: string, kind: StepEntryKind, details: Record<string, unknown> | null) {
    const wanted =
      kind === 'DONE' && record === 'NOTE_TERMS' ? noteTermsSchema : kind === 'DONE' && record === 'TRANSFER' ? transferSchema : kind === 'DONE' && record === 'REPAYMENT' ? paymentSchema : kind === 'PAYMENT' ? paymentSchema : null;
    if (!wanted) {
      if (details !== null) throw new UnprocessableEntityException({ code: 'STEP_DETAILS_UNEXPECTED' });
      return null;
    }
    const parsed = wanted.safeParse(details ?? {});
    if (!parsed.success) throw new UnprocessableEntityException({ code: 'STEP_DETAILS_INVALID' });
    return parsed.data as Record<string, string>;
  }

  async record(tenant: TenantContext, dealId: string, track: StructuringTrack, step: string, body: StepEntryBody, requestId: string) {
    const party = await this.party(tenant, dealId, 'structuring.step_recorded', requestId);
    const definition = this.requireStep(track, step);
    if (body.kind === 'PAYMENT' && definition.record !== 'PAYMENTS') throw new UnprocessableEntityException({ code: 'STEP_NO_PAYMENTS' });
    const details = this.details(definition.record, body.kind, body.details);
    await withTenant(this.prisma, tenant, async (tx) => {
      if (!(await tx.structuringTrack.findFirst({ where: { dealId, track }, select: { id: true } }))) throw new UnprocessableEntityException({ code: 'TRACK_NOT_OPEN' });
      // bounded: one step's records on one pact (tens at most)
      const own = await tx.structuringEntry.findMany({ where: { dealId, track, step }, orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }] });
      const state = stepState(definition, own.map((row) => ({ id: row.id, kind: row.kind as StepEntryKind, capacity: row.capacity as StructuringCapacity, recordedAt: row.recordedAt.toISOString() })), null);
      if (body.kind === 'DONE' && state.done) throw new UnprocessableEntityException({ code: 'STEP_DONE' });
      if (body.kind === 'REOPENED' && !state.done) throw new UnprocessableEntityException({ code: 'STEP_NOT_DONE' });
      if (body.kind === 'CONFIRMED') {
        if (!mayConfirm(definition, party.capacity)) throw new ForbiddenException('Only the step’s advisor seat confirms it');
        if (!state.done) throw new UnprocessableEntityException({ code: 'STEP_NOT_DONE' });
        if (state.confirmed) throw new UnprocessableEntityException({ code: 'STEP_CONFIRMED' });
      }
      const id = newId();
      await tx.structuringEntry.create({
        data: { id, organizationId: tenant.organizationId, dealId, track, step, kind: body.kind, capacity: party.capacity, note: body.note, details: (details ?? undefined) as Prisma.InputJsonValue | undefined, recordedBy: tenant.userId },
      });
      const action = { DONE: 'step_done', REOPENED: 'step_reopened', CONFIRMED: 'step_confirmed', NOTE: 'step_noted', PAYMENT: 'payment_recorded' }[body.kind];
      await this.trail(tx, tenant, dealId, action, 'structuring_entry', id, requestId, { track, step, capacity: party.capacity });
      // Completing the transfer makes the trust the seller of record; reopening it restores the seller as recorded.
      if (definition.record === 'TRANSFER' && (body.kind === 'DONE' || body.kind === 'REOPENED')) {
        const transfer = body.kind === 'DONE' ? (details as { trustName: string; trusteeName: string }) : null;
        const recordId = newId();
        await tx.pactSellerOfRecord.create({
          data: { id: recordId, organizationId: tenant.organizationId, dealId, kind: transfer ? 'TRUST' : 'ORIGINAL', name: transfer?.trustName ?? '', trusteeName: transfer?.trusteeName ?? '', recordedBy: tenant.userId },
        });
        // Shared with the buyer: who signs and is paid. The audit names the record, never the structuring step behind it.
        await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action: transfer ? 'deal.seller_of_record_set' : 'deal.seller_of_record_restored', targetType: 'pact_seller_of_record', targetId: recordId, outcome: 'SUCCEEDED', requestId });
      }
    });
    return this.view(tenant, dealId, requestId);
  }

  /** Evidence on a step: a PDF, scanned like any upload, stored apart from the pact's document library. */
  async attach(tenant: TenantContext, dealId: string, track: StructuringTrack, step: string, body: StructuringDocumentBody, requestId: string) {
    await this.party(tenant, dealId, 'structuring.document_attached', requestId);
    const definition = this.requireStep(track, step);
    if (!definition.evidence) throw new UnprocessableEntityException({ code: 'STEP_NO_EVIDENCE' });
    let validated;
    try {
      validated = await validateUpload(body, this.files.scanner);
    } catch (error) {
      if (!(error instanceof UploadRejectedError)) throw error;
      if (error.reason === 'TOO_LARGE') throw new PayloadTooLargeException();
      if (error.reason === 'UNSUPPORTED_TYPE' || error.reason === 'TYPE_MISMATCH') throw new UnsupportedMediaTypeException();
      if (error.reason === 'SCAN_UNAVAILABLE') throw new ServiceUnavailableException();
      if (error.reason === 'MALWARE') throw new UnprocessableEntityException({ code: 'UPLOAD_MALWARE' });
      throw new BadRequestException();
    }
    await withTenant(this.prisma, tenant, async (tx) => {
      if (!(await tx.structuringTrack.findFirst({ where: { dealId, track }, select: { id: true } }))) throw new UnprocessableEntityException({ code: 'TRACK_NOT_OPEN' });
    });
    const id = newId();
    const objectKey = tenantObjectKey(tenant.organizationId, dealId, 'structuring', id);
    await this.files.objectStore.put(objectKey, validated.bytes, { contentType: validated.contentType, sha256: validated.sha256 });
    try {
      await withTenant(this.prisma, tenant, async (tx) => {
        await tx.structuringDocument.create({
          data: { id, organizationId: tenant.organizationId, dealId, track, step, fileName: validated.fileName, contentType: validated.contentType, byteSize: validated.bytes.length, sha256: validated.sha256, objectKey, uploadedBy: tenant.userId },
        });
        await this.trail(tx, tenant, dealId, 'document_attached', 'structuring_document', id, requestId, { track, step });
      });
    } catch (error) {
      await this.files.objectStore.delete(objectKey);
      throw error;
    }
    return this.view(tenant, dealId, requestId);
  }

  async download(tenant: TenantContext, dealId: string, documentId: string, requestId: string) {
    await this.party(tenant, dealId, 'structuring.document_read', requestId);
    const document = await withTenant(this.prisma, tenant, (tx) => tx.structuringDocument.findFirst({ where: { id: documentId, dealId } }));
    if (!document) throw new NotFoundException();
    let bytes: Uint8Array;
    try {
      bytes = await this.files.objectStore.get(document.objectKey);
    } catch {
      throw new ServiceUnavailableException();
    }
    if (createHash('sha256').update(bytes).digest('hex') !== document.sha256) throw new ConflictException();
    await withTenant(this.prisma, tenant, (tx) => this.trail(tx, tenant, dealId, 'document_read', 'structuring_document', documentId, requestId));
    return { bytes, contentType: document.contentType, fileName: document.fileName };
  }

  /** The seller seats a CPA or estate attorney from the seller's party. Advisors confirm; they do not seat others. */
  async seat(tenant: TenantContext, dealId: string, body: SeatAdvisorBody, requestId: string) {
    const party = await this.party(tenant, dealId, 'structuring.advisor_seated', requestId);
    if (party.capacity !== 'SELLER') throw new ForbiddenException('The seller seats advisors');
    if (body.userId === tenant.userId) throw new UnprocessableEntityException({ code: 'ADVISOR_SELF' });
    await withTenant(this.prisma, tenant, async (tx) => {
      if (!(await this.partyMembers(tx, dealId, party.initiatedBy)).includes(body.userId)) throw new UnprocessableEntityException({ code: 'ADVISOR_NOT_SELLER_SIDE' });
      if (await tx.structuringAdvisor.findFirst({ where: { dealId, userId: body.userId, endedAt: null }, select: { id: true } })) throw new UnprocessableEntityException({ code: 'ADVISOR_SEATED' });
      const id = newId();
      await tx.structuringAdvisor.create({ data: { id, organizationId: tenant.organizationId, dealId, userId: body.userId, capacity: body.capacity, designatedBy: tenant.userId } });
      await this.trail(tx, tenant, dealId, 'advisor_seated', 'structuring_advisor', id, requestId, { capacity: body.capacity });
    });
    return this.view(tenant, dealId, requestId);
  }

  async endSeat(tenant: TenantContext, dealId: string, advisorId: string, requestId: string) {
    const party = await this.party(tenant, dealId, 'structuring.advisor_ended', requestId);
    if (party.capacity !== 'SELLER') throw new ForbiddenException('The seller seats advisors');
    await withTenant(this.prisma, tenant, async (tx) => {
      const seat = await tx.structuringAdvisor.findFirst({ where: { id: advisorId, dealId, endedAt: null } });
      if (!seat) throw new NotFoundException();
      await tx.structuringAdvisor.update({ where: { id: advisorId }, data: { endedAt: new Date(), endedBy: tenant.userId } });
      await this.trail(tx, tenant, dealId, 'advisor_ended', 'structuring_advisor', advisorId, requestId, { capacity: seat.capacity });
    });
    return this.view(tenant, dealId, requestId);
  }

  /** The CPA's modelled tax-burn reserve: recorded as given. Pactlab computes nothing from it. */
  async recordBurnReserve(tenant: TenantContext, dealId: string, body: BurnReserveBody, requestId: string) {
    const party = await this.party(tenant, dealId, 'structuring.burn_reserve_recorded', requestId);
    await withTenant(this.prisma, tenant, async (tx) => {
      const id = newId();
      await tx.structuringBurnReserve.create({ data: { id, organizationId: tenant.organizationId, dealId, amount: body.amount, currency: body.currency, note: body.note, capacity: party.capacity, recordedBy: tenant.userId } });
      await this.trail(tx, tenant, dealId, 'burn_reserve_recorded', 'structuring_burn_reserve', id, requestId, { capacity: party.capacity });
    });
    return this.view(tenant, dealId, requestId);
  }

  /** The seller's structuring trail, newest first (T-126: keyset-paged). */
  async events(tenant: TenantContext, dealId: string, query: PageQuery, requestId: string): Promise<Page<StructuringEventView>> {
    await this.party(tenant, dealId, 'structuring.trail_read', requestId);
    return withTenant(this.prisma, tenant, async (tx) => {
      const [rows, total] = await Promise.all([
        tx.structuringEvent.findMany({ where: { dealId, ...afterCursor('occurredAt', query.cursor, { asDate: true }) }, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], take: query.limit + 1 }),
        tx.structuringEvent.count({ where: { dealId } }),
      ]);
      const names = await this.names(tx, rows.map((row) => row.actorUserId));
      return toPage(rows, query, total, (row) => row.occurredAt, (row) => ({ id: row.id, action: row.action, by: names.get(row.actorUserId) ?? 'a team member', at: row.occurredAt.toISOString(), details: strings(row.details) }));
    });
  }
}
