import { createHmac, timingSafeEqual } from 'node:crypto';
import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, Optional, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { SIGNING_PROVIDERS, SigningProviderError, type DocuSignTokens, type SigningProviderName } from '@pactlab/connectors';
import { appendAuditEvent, withTenant, type PactEventInput, type PrismaClient, type TransactionClient } from '@pactlab/db';
import { newId, permissionsForDealRole, type DealRole, type EnvelopeStatus, type TenantContext } from '@pactlab/domain';
import { DealAccess } from '../deals/deal-access';
import { DOCUMENT_OBJECT_STORE, type DocumentObjectStore } from '../documents/documents.repository';
import { PhasesService } from '../phases/phases.service';
import { termSide } from '../pricing/pricing.service';
import { IC_STATE_LABELS, icStatus } from '../ic/ic-state';
import { SigningService } from '../signing/signing.service';
import { loiSatisfied } from './loi-gate';
import { closingConfirmation } from '../confirmation/confirmation-state';
import { closingFinancing } from '../financing/financing-state';
import { PactEndHooks } from '../deals/pact-end';
import { PRISMA } from '../tokens';
import type { ClosingItemBody, DisputeBody, EsignBody, PaidBody, SignatoryBody } from './close.schemas';
import { CLOSE_DEPENDENCIES, type CloseDependencies } from './close.dependencies';
import { SIGN_ANCHORS, termSheetPdf } from './term-sheet';
import { noteRepaymentItem, sellerOfRecord, type NoteRepaymentItem } from '../structuring/seller-of-record';
import { documentCopy } from '../document-copy/catalogs';
import { DOCUMENT_LANGUAGES, resolveDocumentLanguage } from '../document-copy/document-copy';

export { CLOSE_DEPENDENCIES, type CloseDependencies } from './close.dependencies';

type Side = 'BUYER' | 'SELLER';
/** An envelope still out for signature (sent, or opened by a signer). */
const envelopeOpen = (envelope: { status: string } | undefined) => envelope?.status === 'SENT' || envelope?.status === 'DELIVERED';
const canRead = (role: DealRole) => permissionsForDealRole(role).has('DEAL_READ');
const actor = (role: DealRole) => termSide(role) !== null;
const isLead = (role: DealRole) => role === 'DEAL_LEAD';

export interface CloseView {
  readonly me: { readonly side: Side | null };
  readonly signatories: Readonly<Record<Side, { readonly userId: string; readonly name: string } | null>>;
  readonly candidates: Readonly<Record<Side, readonly { readonly userId: string; readonly name: string }[]>>;
  readonly agreed: {
    readonly batchId: string;
    readonly version: number;
    readonly agreedAt: string;
    readonly declinedAt: string | null;
    readonly signoffs: readonly { readonly side: Side; readonly name: string; readonly method: 'IN_APP' | 'ESIGN'; readonly signedAt: string }[];
    readonly envelope: { readonly id: string; readonly provider: SigningProviderName; readonly providerLabel: string; readonly status: EnvelopeStatus; readonly reason: string | null; readonly sentAt: string; readonly signedBy: readonly Side[] } | null;
  } | null;
  readonly items: readonly {
    readonly id: string;
    readonly kind: 'CONDITION' | 'FUNDS';
    readonly title: string;
    readonly ownerSide: Side;
    readonly amount: string | null;
    readonly currency: string | null;
    readonly paid: { readonly on: string; readonly reference: string; readonly by: string; readonly proofDocumentId: string | null } | null;
    readonly dispute: { readonly note: string; readonly at: string } | null;
    readonly done: { readonly by: string; readonly at: string } | null;
  }[];
  /** What new envelopes go out with (the organization's setting, or its stated fallback). */
  readonly esign: { readonly provider: SigningProviderName | null; readonly label: string | null; readonly note: string | null };
  /** Buyer financing (T-117), as the reader may see it: the posture, the earnest deposit, and a contingency in the agreed terms. */
  readonly financing: {
    readonly headline: string;
    readonly escrow: string | null;
    readonly contingency: { readonly amount: string; readonly currency: string; readonly dueOn: string | null; readonly met: boolean } | null;
  } | null;
  /** What still stands between the pact and its close; empty when it can close. */
  readonly missing: readonly string[];
  readonly closed: { readonly at: string; readonly buyer: string; readonly seller: string } | null;
  /** Who signs and is paid as the seller (T-122): a trust and its trustee once a transfer completed; null when it is the seller as recorded. Both sides see it. */
  readonly sellerOfRecord: { readonly name: string; readonly trusteeName: string } | null;
  /** The seller's own closing items (T-122), present only for the seller's party: the trust's note repaid from proceeds. Never part of the joint checklist. */
  readonly sellerOnly?: { readonly noteRepayment: NoteRepaymentItem };
}

/**
 * The two-sided close (T-107, ADR 0022). Each side names its signatory; an
 * agreed version is signed off by both (in the app, or by e-signature from the
 * buyer organization's own DocuSign); both sides work a closing checklist,
 * including the funds transfer (the buyer records it, the seller confirms it;
 * Pactlab never moves money); and the pact closes only when all of it is done.
 */
@Injectable()
export class CloseService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(CLOSE_DEPENDENCIES) private readonly deps: CloseDependencies,
    @Inject(DOCUMENT_OBJECT_STORE) private readonly documents: DocumentObjectStore,
    @Inject(SigningService) private readonly signing: SigningService,
    @Optional() @Inject(PhasesService) private readonly phases: PhasesService | null,
    @Optional() @Inject(PactEndHooks) private readonly pactEnd?: PactEndHooks,
  ) {}

  private audit(tx: TransactionClient, tenant: TenantContext, dealId: string, action: string, targetType: string, targetId: string, requestId: string, notify?: PactEventInput) {
    return appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action, targetType, targetId, outcome: 'SUCCEEDED', requestId, notify: notify ?? null });
  }

  /** The side's current named signatory (also used by the letter of intent, T-119). */
  async signatory(tx: TransactionClient, dealId: string, side: Side) {
    return tx.pactSignatory.findFirst({ where: { dealId, side }, orderBy: [{ namedAt: 'desc' }, { id: 'desc' }] });
  }

  /** The latest agreed version, if it is the latest proposed one (a newer proposal reopens the round). */
  /** The latest agreed version (the letter of intent quotes it, T-119). */
  async agreedBatch(tx: TransactionClient, dealId: string) {
    const latest = await tx.termProposalBatch.findFirst({ where: { dealId, proposedAt: { not: null } }, orderBy: { version: 'desc' }, include: { terms: { orderBy: { ordinal: 'asc' } }, signoffs: true, envelopes: { where: { loiId: null }, orderBy: { sentAt: 'desc' }, take: 1 } } });
    return latest?.agreedAt ? latest : null;
  }

  async view(tenant: TenantContext, dealId: string, requestId: string): Promise<CloseView> {
    const role = await this.access.require(tenant, dealId, canRead, { action: 'close.viewed', requestId });
    // The polling fallback: open envelopes converge even when a webhook was missed (T-136).
    await this.signing.reconcile(tenant, dealId);
    return withTenant(this.prisma, tenant, async (tx) => {
      const [buyer, seller, agreed, items, deal, members, signingProvider, proposedAny] = await Promise.all([
        this.signatory(tx, dealId, 'BUYER'),
        this.signatory(tx, dealId, 'SELLER'),
        this.agreedBatch(tx, dealId),
        // bounded: one pact's own records of this kind (tens: a checklist, versions, entries, its sources)
        tx.closingItem.findMany({ where: { dealId }, orderBy: { createdAt: 'asc' } }),
        tx.deal.findUnique({ where: { id: dealId }, select: { closedAt: true, closedByBuyer: true, closedBySeller: true } }),
        // bounded: one pact's own records of this kind (tens: a checklist, versions, entries, its sources)
        tx.dealMembership.findMany({ where: { dealId, status: 'ACTIVE' }, select: { userId: true, role: true } }),
        this.signing.forNewEnvelope(tx, tenant.organizationId),
        tx.termProposalBatch.count({ where: { dealId, proposedAt: { not: null } } }),
      ]);
      const [record, repayment] = [await sellerOfRecord(tx, dealId), await noteRepaymentItem(tx, dealId)];
      const ids = [...new Set([...members.map((member) => member.userId), ...items.flatMap((item) => [item.doneBy, item.paidBy]), deal?.closedByBuyer, deal?.closedBySeller].filter((id): id is string => Boolean(id)))];
      // bounded: the ids just above (one page, or the few people and records it names)
      const users = new Map((await tx.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } })).map((user) => [user.id, user.displayName]));
      const name = (id: string | null | undefined) => (id ? (users.get(id) ?? 'a team member') : '');
      const envelope = agreed?.envelopes[0] ?? null;
      const signedBy = envelope && envelope.provider === 'FIXTURE' && this.deps.fixtureSigning ? this.deps.fixtureSigning.signedBy(envelope.providerEnvelopeId) : [];
      // bounded: the ids just above (one page, or the few people and records it names)
      const emails = new Map((await tx.user.findMany({ where: { id: { in: [buyer?.userId, seller?.userId].filter((id): id is string => Boolean(id)) } }, select: { id: true, email: true } })).map((user) => [user.id, (user.email ?? '').toLowerCase()]));

      const missing: string[] = [];
      if (proposedAny === 0) missing.push('Agree terms on Pactlab first.');
      else if (!agreed || agreed.declinedAt) missing.push('Agree a version of the terms (both sides).');
      if (!buyer) missing.push('Name the buyer’s signatory.');
      if (!seller) missing.push('Name the seller’s signatory.');
      if (agreed && !agreed.declinedAt) for (const side of ['BUYER', 'SELLER'] as const) if (!agreed.signoffs.some((signoff) => signoff.side === side)) missing.push(`${side === 'BUYER' ? 'The buyer' : 'The seller'} signs off the agreed terms.`);
      // The investment committee (T-118): the buyer's side waits for approval when the pact requires it. Never shown to the seller.
      if (termSide(role) === 'BUYER') {
        const ic = await icStatus(tx, tenant.organizationId, dealId);
        if (!ic.satisfied) missing.push(`Investment committee approval (${IC_STATE_LABELS[ic.state]}).`);
        // The closing checklist (T-197): once the buyer has run the confirmation pass, every material item
        // closes confirmed or by the buyer's recorded waiver. Buyer-confidential, so never shown to the seller.
        for (const item of (await closingConfirmation(tx, dealId)).open) missing.push(`Confirm before close, or waive: ${item.title}.`);
      }
      // A letter of intent, when the pact requires one (T-119): two-sided, so both sides see it.
      if (!(await loiSatisfied(tx, dealId))) missing.push('A countersigned letter of intent.');
      // Buyer financing (T-117): a financing contingency, gaps in the plan and the earnest deposit come before the funds.
      const financing = await closingFinancing(tx, dealId, termSide(role) === 'SELLER' ? 'SELLER' : 'BUYER');
      const contingency = agreed?.agreedAt && !agreed.declinedAt ? agreed.terms.find((term) => term.lever === 'FINANCING_CONTINGENCY') : undefined;
      const contingencyMet = financing ? financing.posture.level === 'COMMITTED' || financing.posture.level === 'CLEARED' : false;
      if (contingency && !contingencyMet) missing.push(`Financing contingency: the buyer’s financing in place by ${contingency.dueOn?.toISOString().slice(0, 10) ?? 'the agreed date'}.`);
      for (const blocker of financing?.posture.blockers ?? []) missing.push(`Financing: ${blocker}`);
      if (financing?.escrow?.status === 'DEPOSITED') missing.push(financing.escrow.confirmed ? 'Earnest money: record it applied against the price at close.' : 'Earnest money: the seller confirms the deposit.');
      for (const item of items) if (!item.doneAt) missing.push(item.kind === 'FUNDS' ? `Funds: ${item.paidAt ? 'the seller confirms receipt' : 'the buyer records the payment'} (${item.title}).` : `${item.title} (${item.ownerSide === 'BUYER' ? 'buyer' : 'seller'}).`);

      return {
        me: { side: termSide(role) },
        signatories: {
          BUYER: buyer ? { userId: buyer.userId, name: name(buyer.userId) } : null,
          SELLER: seller ? { userId: seller.userId, name: name(seller.userId) } : null,
        },
        candidates: {
          BUYER: members.filter((member) => termSide(member.role as DealRole) === 'BUYER').map((member) => ({ userId: member.userId, name: name(member.userId) })),
          SELLER: members.filter((member) => member.role === 'TARGET_CONTRIBUTOR').map((member) => ({ userId: member.userId, name: name(member.userId) })),
        },
        agreed: agreed?.agreedAt
          ? {
              batchId: agreed.id,
              version: agreed.version,
              agreedAt: agreed.agreedAt.toISOString(),
              declinedAt: agreed.declinedAt?.toISOString() ?? null,
              signoffs: agreed.signoffs.map((signoff) => ({ side: signoff.side as Side, name: name(signoff.userId), method: signoff.method as 'IN_APP' | 'ESIGN', signedAt: signoff.signedAt.toISOString() })),
              envelope: envelope
                ? {
                    id: envelope.id,
                    provider: envelope.provider as SigningProviderName,
                    providerLabel: SIGNING_PROVIDERS[envelope.provider as SigningProviderName]?.label ?? envelope.provider,
                    status: envelope.status as EnvelopeStatus,
                    reason: envelope.statusReason,
                    sentAt: envelope.sentAt.toISOString(),
                    signedBy: (['BUYER', 'SELLER'] as const).filter((side) => signedBy.includes(emails.get(side === 'BUYER' ? envelope.buyerSignatory : envelope.sellerSignatory) ?? '-')),
                  }
                : null,
            }
          : null,
        items: items.map((item) => ({
          id: item.id,
          kind: item.kind as 'CONDITION' | 'FUNDS',
          title: item.title,
          ownerSide: item.ownerSide as Side,
          amount: item.amount?.toFixed(2) ?? null,
          currency: item.currency,
          paid: item.paidAt && item.paidOn ? { on: item.paidOn.toISOString().slice(0, 10), reference: item.paidReference ?? '', by: name(item.paidBy), proofDocumentId: item.proofDocumentId } : null,
          dispute: item.disputedAt && !item.paidAt ? { note: item.disputeNote ?? '', at: item.disputedAt.toISOString() } : null,
          done: item.doneAt ? { by: name(item.doneBy), at: item.doneAt.toISOString() } : null,
        })),
        esign: { provider: signingProvider.chosen?.name ?? null, label: signingProvider.chosen ? SIGNING_PROVIDERS[signingProvider.chosen.name].label : null, note: signingProvider.note },
        financing: financing
          ? {
              headline: financing.posture.headline,
              escrow: financing.posture.escrow,
              contingency: contingency ? { amount: contingency.amount.toFixed(2), currency: contingency.currency, dueOn: contingency.dueOn?.toISOString().slice(0, 10) ?? null, met: contingencyMet } : null,
            }
          : null,
        missing: deal?.closedAt ? [] : missing,
        closed: deal?.closedAt ? { at: deal.closedAt.toISOString(), buyer: name(deal.closedByBuyer), seller: name(deal.closedBySeller) } : null,
        sellerOfRecord: record ? { name: record.name, trusteeName: record.trusteeName } : null,
        ...(repayment ? { sellerOnly: { noteRepayment: repayment } } : {}),
      };
    });
  }

  /** Each side names its own signatory: the buyer's deal lead for the buyer; any seller contributor for the seller. */
  async nameSignatory(tenant: TenantContext, dealId: string, side: Side, body: SignatoryBody, requestId: string) {
    await this.access.require(tenant, dealId, side === 'BUYER' ? isLead : (r: DealRole) => r === 'TARGET_CONTRIBUTOR', { action: 'signatory.named', requestId });
    await withTenant(this.prisma, tenant, async (tx) => {
      const agreed = await this.agreedBatch(tx, dealId);
      if (agreed?.signoffs.some((signoff) => signoff.side === side)) throw new ConflictException('This side has signed; its signatory is fixed for this version');
      const member = await tx.dealMembership.findFirst({ where: { dealId, userId: body.userId, status: 'ACTIVE' } });
      if (!member || termSide(member.role as DealRole) !== side) throw new UnprocessableEntityException('Name someone on this side of the pact');
      const row = await tx.pactSignatory.create({ data: { id: newId(), organizationId: tenant.organizationId, dealId, side, userId: body.userId, namedBy: tenant.userId } });
      await this.audit(tx, tenant, dealId, 'signatory.named', 'pact_signatory', row.id, requestId);
    });
    return this.view(tenant, dealId, requestId);
  }

  /** The buyer signs only once its investment committee has approved, when the pact requires it (T-118). */
  private async requireIcApproval(tx: TransactionClient, tenant: TenantContext, dealId: string) {
    const ic = await icStatus(tx, tenant.organizationId, dealId);
    if (!ic.satisfied) throw new UnprocessableEntityException({ code: 'IC_APPROVAL_REQUIRED' });
  }

  private async requireOpenAgreed(tx: TransactionClient, dealId: string, batchId: string) {
    const agreed = await this.agreedBatch(tx, dealId);
    if (!agreed || agreed.id !== batchId) throw new ConflictException('Only the latest agreed version is signed');
    if (agreed.declinedAt) throw new ConflictException('This version was declined; agree a new one');
    return agreed;
  }

  /** In-app sign-off by the caller, who must be their side's signatory. */
  async signOff(tenant: TenantContext, dealId: string, batchId: string, requestId: string) {
    const role = await this.access.require(tenant, dealId, actor, { action: 'terms.signed_off', requestId });
    const side = termSide(role) as Side;
    await withTenant(this.prisma, tenant, async (tx) => {
      const agreed = await this.requireOpenAgreed(tx, dealId, batchId);
      if ((await this.signatory(tx, dealId, side))?.userId !== tenant.userId) throw new ForbiddenException('Only your side’s signatory signs off');
      if (side === 'BUYER') await this.requireIcApproval(tx, tenant, dealId);
      if (!(await loiSatisfied(tx, dealId))) throw new UnprocessableEntityException({ code: 'LOI_REQUIRED' });
      if (envelopeOpen(agreed.envelopes[0])) throw new ConflictException('Sent for e-signature: sign there');
      if (agreed.signoffs.some((signoff) => signoff.side === side)) throw new ConflictException('Already signed off');
      const row = await tx.termSignoff.create({ data: { id: newId(), organizationId: tenant.organizationId, dealId, batchId, side, userId: tenant.userId, method: 'IN_APP' } });
      await this.audit(tx, tenant, dealId, 'terms.signed_off', 'term_signoff', row.id, requestId);
    });
    return this.view(tenant, dealId, requestId);
  }

  /** A signatory turns the agreed version down before anyone signs; a new version follows. */
  async decline(tenant: TenantContext, dealId: string, batchId: string, requestId: string) {
    const role = await this.access.require(tenant, dealId, actor, { action: 'terms.declined', requestId });
    await withTenant(this.prisma, tenant, async (tx) => {
      const agreed = await this.requireOpenAgreed(tx, dealId, batchId);
      if ((await this.signatory(tx, dealId, termSide(role) as Side))?.userId !== tenant.userId) throw new ForbiddenException('Only a signatory declines');
      if (agreed.signoffs.length > 0 || envelopeOpen(agreed.envelopes[0])) throw new ConflictException('Signing has started');
      await tx.termProposalBatch.update({ where: { id: batchId }, data: { declinedAt: new Date(), declinedBy: tenant.userId } });
      await this.audit(tx, tenant, dealId, 'terms.declined', 'term_proposal_batch', batchId, requestId);
    });
    return this.view(tenant, dealId, requestId);
  }

  /** The term sheet of an agreed version, as both sides download and sign it. */
  async termSheet(tenant: TenantContext, dealId: string, batchId: string, requestId: string): Promise<{ bytes: Uint8Array; sha256: string; fileName: string }> {
    await this.access.require(tenant, dealId, canRead, { action: 'terms.term_sheet', requestId });
    return withTenant(this.prisma, tenant, async (tx) => {
      const agreed = await this.agreedBatch(tx, dealId);
      if (!agreed || agreed.id !== batchId || !agreed.agreedAt) throw new NotFoundException();
      return { ...(await this.render(tx, dealId, agreed)), fileName: `Term sheet v${agreed.version}.pdf` };
    });
  }

  private async render(tx: TransactionClient, dealId: string, agreed: NonNullable<Awaited<ReturnType<CloseService['agreedBatch']>>>) {
    const [deal, parties, buyer, seller, record] = await Promise.all([
      tx.deal.findUnique({ where: { id: dealId }, select: { name: true, workingLanguage: true, organization: { select: { defaultLocale: true } } } }),
      // bounded: one pact's own records of this kind (tens: a checklist, versions, entries, its sources)
      tx.dealParty.findMany({ where: { dealId }, select: { role: true, name: true } }),
      this.signatory(tx, dealId, 'BUYER'),
      this.signatory(tx, dealId, 'SELLER'),
      sellerOfRecord(tx, dealId),
    ]);
    // bounded: the ids just above (one page, or the few people and records it names)
    const names = new Map((await tx.user.findMany({ where: { id: { in: [buyer?.userId, seller?.userId].filter((id): id is string => Boolean(id)) } }, select: { id: true, displayName: true } })).map((user) => [user.id, user.displayName]));
    const input = {
      dealName: deal?.name ?? 'Pact',
      buyerName: parties.find((party) => party.role === 'BUYER')?.name ?? 'Buyer',
      sellerName: parties.find((party) => party.role === 'SELLER')?.name ?? 'Seller',
      version: agreed.version,
      agreedAt: (agreed.agreedAt as Date).toISOString(),
      terms: agreed.terms.map((term) => ({ lever: term.lever, amount: term.amount.toFixed(2), currency: term.currency, note: term.sellerNote, dueOn: term.dueOn?.toISOString().slice(0, 10) ?? null })),
      signatories: { buyer: (buyer && names.get(buyer.userId)) ?? 'Buyer signatory', seller: (seller && names.get(seller.userId)) ?? 'Seller signatory' },
      ...(record ? { sellerOfRecord: record } : {}),
    };
    // In the pact's working language (T-174c). A sheet already sent for signature is frozen by its digest:
    // it renders in the language whose bytes match the envelope, never re-translated after a language change.
    const current = resolveDocumentLanguage(deal?.workingLanguage, deal?.organization.defaultLocale);
    const sent = agreed.envelopes[0]?.termSheetSha256;
    if (!sent) return termSheetPdf(input, documentCopy(current));
    for (const language of [current, ...DOCUMENT_LANGUAGES.filter((other) => other !== current)]) {
      const sheet = await termSheetPdf(input, documentCopy(language));
      if (sheet.sha256 === sent) return sheet;
    }
    return termSheetPdf(input, documentCopy(current));
  }

  /**
   * Send the agreed version for e-signature through the signing seam (T-136): the provider is the
   * buyer organization's setting (Pactlab signing, or its own DocuSign); the term sheet, and the
   * final agreement if one is attached.
   */
  async sendForSignature(tenant: TenantContext, dealId: string, batchId: string, body: EsignBody, requestId: string) {
    await this.access.require(tenant, dealId, (r: DealRole) => termSide(r) === 'BUYER', { action: 'terms.esign_sent', requestId });
    await withTenant(this.prisma, tenant, async (tx) => {
      const agreed = await this.requireOpenAgreed(tx, dealId, batchId);
      await this.requireIcApproval(tx, tenant, dealId);
      if (!(await loiSatisfied(tx, dealId))) throw new UnprocessableEntityException({ code: 'LOI_REQUIRED' });
      if (agreed.signoffs.length > 0 || envelopeOpen(agreed.envelopes[0])) throw new ConflictException('Signing has started');
      const [buyer, seller] = [await this.signatory(tx, dealId, 'BUYER'), await this.signatory(tx, dealId, 'SELLER')];
      if (!buyer || !seller) throw new ConflictException('Name both signatories first');
      // bounded: the ids just above (one page, or the few people and records it names)
      const people = new Map((await tx.user.findMany({ where: { id: { in: [buyer.userId, seller.userId] } }, select: { id: true, displayName: true, email: true } })).map((user) => [user.id, user]));
      const [buyerUser, sellerUser] = [people.get(buyer.userId), people.get(seller.userId)];
      if (!buyerUser?.email || !sellerUser?.email) throw new ConflictException({ code: 'SIGNATORY_EMAIL_MISSING' });
      const sheet = await this.render(tx, dealId, agreed);
      const documents = [{ name: `Term sheet v${agreed.version}.pdf`, fileExtension: 'pdf' as const, bytes: sheet.bytes }];
      if (body.agreementDocumentId) {
        const document = await tx.document.findFirst({ where: { id: body.agreementDocumentId, dealId, visibility: 'SHARED', contentType: 'application/pdf' } });
        if (!document) throw new UnprocessableEntityException('Attach a PDF both sides can see');
        documents.push({ name: document.fileName, fileExtension: 'pdf', bytes: await this.documents.get(document.objectKey) });
      }
      const row = await this.signing.send(
        tx,
        tenant,
        {
          dealId,
          batchId,
          loiId: null,
          documentSha256: sheet.sha256,
          agreementDocumentId: body.agreementDocumentId,
          buyerSignatory: buyer.userId,
          sellerSignatory: seller.userId,
          request: {
            emailSubject: `Sign the agreed terms (v${agreed.version})`,
            documents,
            signers: [
              { email: buyerUser.email, name: buyerUser.displayName, anchor: SIGN_ANCHORS.BUYER },
              { email: sellerUser.email, name: sellerUser.displayName, anchor: SIGN_ANCHORS.SELLER },
            ],
          },
        },
      );
      // T-145: both signatories are asked to sign, at once (the sender is never told of their own envelope).
      await this.audit(tx, tenant, dealId, 'terms.esign_sent', 'signature_envelope', row.id, requestId, { type: 'SIGNATURE_REQUESTED', dedupeKey: `envelope:${row.id}:sent`, visibility: 'SHARED', audience: 'USERS', users: [buyer.userId, seller.userId] });
    });
    return this.view(tenant, dealId, requestId);
  }

  /** Fixture e-signature (outside production): the caller signs as their side's signatory on the envelope. */
  async fixtureSign(tenant: TenantContext, dealId: string, batchId: string, requestId: string) {
    const role = await this.access.require(tenant, dealId, actor, { action: 'terms.esign_signed', requestId });
    const fixture = this.deps.fixtureSigning;
    if (!fixture) throw new NotFoundException();
    const envelope = await withTenant(this.prisma, tenant, async (tx) => {
      const agreed = await this.requireOpenAgreed(tx, dealId, batchId);
      const sent = agreed.envelopes[0];
      if (!sent || sent.provider !== 'FIXTURE' || !envelopeOpen(sent)) throw new ConflictException('No open fixture envelope');
      if ((termSide(role) === 'BUYER' ? sent.buyerSignatory : sent.sellerSignatory) !== tenant.userId) throw new ForbiddenException('Only the named signatory signs');
      const me = await tx.user.findUnique({ where: { id: tenant.userId }, select: { email: true } });
      return { id: sent.providerEnvelopeId, email: me?.email ?? '' };
    });
    await this.signing.fixtureSettled(envelope.id, fixture.sign(envelope.id, envelope.email), null);
    return this.view(tenant, dealId, requestId);
  }

  /** DocuSign Connect: a signed (HMAC) envelope event, recorded once, through the signing seam. */
  docusignEvent(rawBody: Uint8Array, headers: Readonly<Record<string, string | string[] | undefined>>): Promise<{ recorded: boolean }> {
    return this.signing.webhook('DOCUSIGN', rawBody, headers);
  }

  // --- The closing checklist ---------------------------------------------------

  async addItem(tenant: TenantContext, dealId: string, body: ClosingItemBody, requestId: string) {
    await this.access.require(tenant, dealId, actor, { action: 'closing_item.added', requestId });
    await withTenant(this.prisma, tenant, async (tx) => {
      const row = await tx.closingItem.create({
        data:
          body.kind === 'FUNDS'
            ? { id: newId(), organizationId: tenant.organizationId, dealId, kind: 'FUNDS', title: body.title, ownerSide: 'SELLER', amount: body.amount, currency: body.currency, createdBy: tenant.userId }
            : { id: newId(), organizationId: tenant.organizationId, dealId, kind: 'CONDITION', title: body.title, ownerSide: body.ownerSide, createdBy: tenant.userId },
      });
      await this.audit(tx, tenant, dealId, 'closing_item.added', 'closing_item', row.id, requestId);
    });
    return this.view(tenant, dealId, requestId);
  }

  private async item(tx: TransactionClient, dealId: string, itemId: string) {
    const item = await tx.closingItem.findFirst({ where: { id: itemId, dealId } });
    if (!item) throw new NotFoundException();
    if (item.doneAt) throw new ConflictException('Already done');
    return item;
  }

  /** The owning side ticks a condition, or the seller confirms funds received. */
  async tick(tenant: TenantContext, dealId: string, itemId: string, requestId: string) {
    const role = await this.access.require(tenant, dealId, actor, { action: 'closing_item.done', requestId });
    await withTenant(this.prisma, tenant, async (tx) => {
      const item = await this.item(tx, dealId, itemId);
      if (termSide(role) !== item.ownerSide) throw new ForbiddenException(item.kind === 'FUNDS' ? 'The seller confirms receipt' : 'The owning side ticks this item');
      if (item.kind === 'FUNDS' && !item.paidAt) throw new ConflictException('The buyer records the payment first');
      await tx.closingItem.update({ where: { id: itemId }, data: { doneAt: new Date(), doneBy: tenant.userId } });
      await this.audit(tx, tenant, dealId, item.kind === 'FUNDS' ? 'closing_item.funds_confirmed' : 'closing_item.done', 'closing_item', itemId, requestId);
    });
    return this.view(tenant, dealId, requestId);
  }

  /** The buyer records a payment made outside Pactlab: date and reference; never bank details. */
  async recordPayment(tenant: TenantContext, dealId: string, itemId: string, body: PaidBody, requestId: string) {
    const role = await this.access.require(tenant, dealId, actor, { action: 'closing_item.paid', requestId });
    if (termSide(role) !== 'BUYER') throw new ForbiddenException('The buyer records the payment');
    await withTenant(this.prisma, tenant, async (tx) => {
      const item = await this.item(tx, dealId, itemId);
      if (item.kind !== 'FUNDS') throw new UnprocessableEntityException('Not a funds item');
      if (body.proofDocumentId && !(await tx.document.findFirst({ where: { id: body.proofDocumentId, dealId, visibility: 'SHARED' }, select: { id: true } }))) {
        throw new UnprocessableEntityException('Attach proof the seller can see');
      }
      await tx.closingItem.update({
        where: { id: itemId },
        data: { paidAt: new Date(), paidBy: tenant.userId, paidOn: new Date(`${body.paidOn}T00:00:00Z`), paidReference: body.reference, proofDocumentId: body.proofDocumentId, disputedAt: null, disputeNote: null },
      });
      await this.audit(tx, tenant, dealId, 'closing_item.paid', 'closing_item', itemId, requestId);
    });
    return this.view(tenant, dealId, requestId);
  }

  /** The seller has not received it: back to the buyer, with a note. */
  async disputePayment(tenant: TenantContext, dealId: string, itemId: string, body: DisputeBody, requestId: string) {
    const role = await this.access.require(tenant, dealId, actor, { action: 'closing_item.disputed', requestId });
    if (termSide(role) !== 'SELLER') throw new ForbiddenException('The seller disputes a payment');
    await withTenant(this.prisma, tenant, async (tx) => {
      const item = await this.item(tx, dealId, itemId);
      if (item.kind !== 'FUNDS' || !item.paidAt) throw new ConflictException('Nothing recorded to dispute');
      await tx.closingItem.update({ where: { id: itemId }, data: { paidAt: null, paidBy: null, paidOn: null, paidReference: null, proofDocumentId: null, disputedAt: new Date(), disputeNote: body.note } });
      await this.audit(tx, tenant, dealId, 'closing_item.disputed', 'closing_item', itemId, requestId);
    });
    return this.view(tenant, dealId, requestId);
  }

  /** Close the pact: only with both sign-offs on the agreed version and every checklist item done. */
  async close(tenant: TenantContext, dealId: string, requestId: string) {
    await this.access.require(tenant, dealId, isLead, { action: 'deal.closed', requestId });
    const current = await this.view(tenant, dealId, requestId);
    if (current.closed) throw new ConflictException('Already closed');
    if (current.missing.length > 0) throw new ConflictException({ code: 'CLOSE_NOT_READY', missing: current.missing });
    await withTenant(this.prisma, tenant, async (tx) => {
      const agreed = await this.agreedBatch(tx, dealId);
      const by = (side: Side) => agreed?.signoffs.find((signoff) => signoff.side === side)?.userId ?? null;
      await tx.deal.update({ where: { id: dealId }, data: { stage: 'CLOSED', closedAt: new Date(), closedByBuyer: by('BUYER'), closedBySeller: by('SELLER') } });
      await this.audit(tx, tenant, dealId, 'deal.closed', 'deal', dealId, requestId);
    });
    // Closing opens Post-Close: its registers come from diligence output, by reference.
    if (this.phases) await this.phases.generatePostClose(tenant, dealId, requestId);
    // A closed pact needs no bank feed: it is removed at Plaid so its monthly billing stops (T-200d).
    await this.pactEnd?.run(tenant, dealId, 'CLOSED', requestId);
    return this.view(tenant, dealId, requestId);
  }

  // --- The organization's own DocuSign account -----------------------------------

  private stateFor(tenant: TenantContext, expires: number) {
    const payload = `${tenant.organizationId}.${tenant.userId}.${expires}`;
    return `${payload}.${createHmac('sha256', this.deps.stateSecret).update(`docusign-state:${payload}`).digest('base64url')}`;
  }

  private requireAdmin(tenant: TenantContext) {
    if (tenant.organizationRole !== 'ORG_OWNER' && tenant.organizationRole !== 'ORG_ADMIN') throw new ForbiddenException();
  }

  async docusignStatus(tenant: TenantContext) {
    const connection = await withTenant(this.prisma, tenant, (tx) => tx.organizationConnection.findFirst({ where: { organizationId: tenant.organizationId, provider: 'docusign', disconnectedAt: null } }));
    return {
      available: Boolean(this.deps.docusign && this.deps.secrets),
      connected: connection ? { accountName: connection.accountName, connectedAt: connection.connectedAt.toISOString() } : null,
      canEdit: tenant.organizationRole === 'ORG_OWNER' || tenant.organizationRole === 'ORG_ADMIN',
    };
  }

  /** Where an organization admin signs in to DocuSign to connect the organization's own account. */
  docusignStart(tenant: TenantContext): { url: string } {
    this.requireAdmin(tenant);
    if (!this.deps.docusign || !this.deps.secrets) throw new ServiceUnavailableException({ code: 'DOCUSIGN_NOT_CONFIGURED' });
    return { url: this.deps.docusign.oauth.authorizeUrl(this.deps.docusign.redirectUri, this.stateFor(tenant, Date.now() + 10 * 60_000)) };
  }

  async docusignCallback(tenant: TenantContext, code: string, state: string, requestId: string) {
    this.requireAdmin(tenant);
    const docusign = this.deps.docusign;
    const secrets = this.deps.secrets;
    if (!docusign || !secrets) throw new ServiceUnavailableException({ code: 'DOCUSIGN_NOT_CONFIGURED' });
    const expires = Number(state.split('.')[2]);
    const expected = Buffer.from(this.stateFor(tenant, expires));
    const given = Buffer.from(state);
    if (!Number.isFinite(expires) || expires < Date.now() || expected.length !== given.length || !timingSafeEqual(expected, given)) throw new ForbiddenException();
    let tokens: DocuSignTokens;
    let account;
    try {
      tokens = await docusign.oauth.exchangeCode(code);
      account = await docusign.oauth.defaultAccount(tokens.accessToken);
    } catch (error) {
      if (error instanceof SigningProviderError) throw new UnprocessableEntityException({ code: 'DOCUSIGN_REFUSED' });
      throw error;
    }
    const id = newId();
    const credentialRef = `secretref:${tenant.organizationId}/docusign/${id}`;
    await secrets.put(credentialRef, JSON.stringify(tokens));
    await withTenant(this.prisma, tenant, async (tx) => {
      await tx.organizationConnection.updateMany({ where: { organizationId: tenant.organizationId, provider: 'docusign', disconnectedAt: null }, data: { disconnectedAt: new Date() } });
      await tx.organizationConnection.create({ data: { id, organizationId: tenant.organizationId, provider: 'docusign', credentialRef, accountId: account.accountId, accountName: account.accountName, baseUri: account.baseUri, connectedBy: tenant.userId } });
      await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId: null, actorUserId: tenant.userId, action: 'docusign.connected', targetType: 'organization_connection', targetId: id, outcome: 'SUCCEEDED', requestId });
    });
    return this.docusignStatus(tenant);
  }

  async docusignDisconnect(tenant: TenantContext, requestId: string) {
    this.requireAdmin(tenant);
    await withTenant(this.prisma, tenant, async (tx) => {
      const { count } = await tx.organizationConnection.updateMany({ where: { organizationId: tenant.organizationId, provider: 'docusign', disconnectedAt: null }, data: { disconnectedAt: new Date() } });
      if (count > 0) await appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId: null, actorUserId: tenant.userId, action: 'docusign.disconnected', targetType: 'organization', targetId: tenant.organizationId, outcome: 'SUCCEEDED', requestId });
    });
    return this.docusignStatus(tenant);
  }
}
