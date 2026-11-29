import { ConflictException, Inject, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import {
  D,
  moveBridge,
  priceGuidance,
  sellFastMoves,
  trailingPnl,
  type EvidenceFigureInput,
  type GuidanceFigure,
  type GuidanceRunInput,
  type PriceGuidance,
  type PushbackInput,
  type SellFastMove,
  type StrengthInput,
} from '@pactlab/calculations';
import type { EditPackBody, GuidanceFigureView, SellerPackView, SellerPositionView, SellerView, SetPostureBody } from '@pactlab/contracts';
import { appendAuditEvent, balanceSheetItems, withTenant, type Prisma, type PrismaClient, type TransactionClient } from '@pactlab/db';
import {
  editPackItem,
  formatMoney,
  isCounterpartyRole,
  newId,
  PACK_SECTIONS,
  permissionsForDealRole,
  SELLER_GUIDANCE_ENGINE_VERSION,
  SELLER_POSTURE_ASK,
  sellerPackItem,
  type DealRole,
  type DocumentCitation,
  type Finding,
  type PackItem,
  type SellerMoveKind,
  type SellerPosture,
  type SellerSource,
  type TenantContext,
} from '@pactlab/domain';
import { documentBrand } from '../brand/document-brand';
import { DealAccess } from '../deals/deal-access';
import { DOCUMENT_OBJECT_STORE, type DocumentObjectStore } from '../documents/documents.repository';
import { FindingsService } from '../findings/findings.service';
import { MetricsService } from '../metrics/metrics.service';
import { PhasesService } from '../phases/phases.service';
import { loadImportedPnl } from '../qoe/pnl-evidence';
import { PRISMA } from '../tokens';
import { ValuationService } from '../valuation/valuation.service';
import { sellerPackPdf } from './seller-pack-pdf';

/** The seller's own side: it holds the pact, so it reads its own analysis; a bidder never does. */
const canRead = (role: DealRole) => !isCounterpartyRole(role) && permissionsForDealRole(role).has('BUYER_ANALYSIS_READ');
const canEdit = (role: DealRole) => canRead(role) && permissionsForDealRole(role).has('DEAL_WRITE');

const MAX_SOURCES = 25;
const percent = (value: string) => `${new D(value).times(100).toDecimalPlaces(1).toFixed(1)}%`;

interface StoredRun {
  readonly id: string;
  readonly runAt: Date;
  readonly runBy: string;
  readonly outcome: string;
  readonly derivedFrom: { scenarioId: string; scenarioName: string; runId: string; ranAt: string }[];
  readonly guidance: PriceGuidance | null;
}

/**
 * Seller success (T-196, ADR 0073): the seller's own advocacy layer on a pact the seller holds (a
 * seller-led sale's own side). Price guidance from the seller's own valuation runs, findings and
 * claims; the justification pack, cited line by line; the posture, and under sell fast the price
 * moves the seller picks from. Seller-confidential: the bidders never reach any of it (RLS and roles).
 */
@Injectable()
export class SellerService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DealAccess) private readonly access: DealAccess,
    @Inject(ValuationService) private readonly valuation: ValuationService,
    @Inject(FindingsService) private readonly findings: FindingsService,
    @Inject(PhasesService) private readonly phases: PhasesService,
    @Inject(MetricsService) private readonly metrics: MetricsService,
    @Inject(DOCUMENT_OBJECT_STORE) private readonly store: DocumentObjectStore,
  ) {}

  /** The seller's layer exists only where the seller holds the pact. */
  private async require(tenant: TenantContext, dealId: string, rule: (role: DealRole) => boolean, action: string, requestId: string): Promise<{ role: DealRole; currency: string; name: string }> {
    const role = await this.access.require(tenant, dealId, rule, { action, requestId });
    const deal = await withTenant(this.prisma, tenant, (tx) => tx.deal.findFirst({ where: { id: dealId }, select: { initiatedBy: true, baseCurrency: true, name: true } }));
    if (!deal || deal.initiatedBy !== 'SELLER') throw new NotFoundException();
    return { role, currency: deal.baseCurrency, name: deal.name };
  }

  private audit(tx: TransactionClient, tenant: TenantContext, dealId: string, action: string, targetType: string, targetId: string, requestId: string) {
    return appendAuditEvent(tx, { organizationId: tenant.organizationId, dealId, actorUserId: tenant.userId, action, targetType, targetId, outcome: 'SUCCEEDED', requestId });
  }

  async view(tenant: TenantContext, dealId: string, requestId: string): Promise<SellerView> {
    const { role } = await this.require(tenant, dealId, canRead, 'seller.viewed', requestId);
    return withTenant(this.prisma, tenant, async (tx) => {
      const [posture, run, position, pack] = await Promise.all([
        tx.sellerPosture.findFirst({ where: { dealId }, orderBy: [{ setAt: 'desc' }, { id: 'desc' }] }),
        this.latestRun(tx, dealId),
        tx.sellerPosition.findFirst({ where: { dealId }, orderBy: { version: 'desc' } }),
        tx.sellerPackDraft.findFirst({ where: { dealId }, orderBy: { version: 'desc' } }),
      ]);
      const names = await this.names(tx, [posture?.setBy, run?.runBy, position?.createdBy, pack?.createdBy]);
      const current = posture?.posture as SellerPosture | undefined;
      const guidance = run?.guidance ?? null;
      const moves = guidance && current === 'SELL_FAST' ? sellFastMoves(guidance) : [];
      const positionView = position ? this.positionView(position, names) : null;
      const stale = run ? await this.stale(tx, dealId, run) : false;
      return {
        engineVersion: SELLER_GUIDANCE_ENGINE_VERSION,
        posture: posture ? { posture: posture.posture as SellerPosture, setByName: names.get(posture.setBy) ?? null, setAt: posture.setAt.toISOString() } : null,
        run: run ? { id: run.id, runAt: run.runAt.toISOString(), runByName: names.get(run.runBy) ?? null, stale, derivedFrom: run.derivedFrom } : null,
        guidance: guidance ? { ...this.guidanceView(guidance), recommended: figureView(recommendedFigure(guidance, current ?? null, positionView, run?.id ?? null)) } : null,
        unavailable: !run ? 'NOT_RUN' : guidance ? null : (run.outcome as 'NO_VALUATION_RUN' | 'NO_RUN_IN_CURRENCY'),
        moves: moves.map((move) => ({ key: move.key, label: move.label, buys: move.buys, concession: figureView(move.concession), price: figureView(move.price), terms: move.terms.map((term) => ({ ...term })) })),
        position: positionView,
        pack: pack ? this.packView(pack, names) : null,
        canEdit: canEdit(role),
      };
    });
  }

  /**
   * Run the guidance explicitly, from the seller's latest valuation run on each scenario. Stored and
   * stamped with those runs: it changes only when the seller runs it again.
   */
  async run(tenant: TenantContext, dealId: string, requestId: string): Promise<SellerView> {
    const { currency } = await this.require(tenant, dealId, canEdit, 'seller.guidance_run', requestId);
    const [scenarios, all, claims, metrics] = await Promise.all([
      this.valuation.list(tenant, dealId, requestId),
      this.findings.all(tenant, dealId, requestId),
      this.phases.claims(tenant, dealId, requestId),
      this.metrics.packMetrics(tenant, dealId, requestId),
    ]);
    await withTenant(this.prisma, tenant, async (tx) => {
      const names = await this.documentNames(tx, dealId);
      const sourcesOf = (finding: Finding) => this.findingSources(finding, names);
      const runs: GuidanceRunInput[] = scenarios.items.flatMap((item) =>
        item.latestRun ? [{ scenarioId: item.scenario.id, scenarioName: item.scenario.name, scenarioCase: item.scenario.scenarioCase, runId: item.latestRun.id, ranAt: item.latestRun.ranAt, inputs: item.latestRun.inputs, result: item.latestRun.result }] : [],
      );
      const evidence: EvidenceFigureInput[] = [];
      const imported = await loadImportedPnl(tx, dealId);
      const trailing = trailingPnl(imported.periods);
      if (!('unavailable' in trailing)) {
        const rows: SellerSource[] = [{ kind: 'IMPORT_ROWS', label: `Imported P&L (${trailing.evidenceIds.length} rows, ${trailing.from}–${trailing.to})`, documentId: null, pageNumber: null, evidenceItemIds: trailing.evidenceIds.slice(0, 500) }];
        evidence.push({ key: 'pnl:revenue', label: `Trailing revenue (${trailing.from}–${trailing.to})`, value: trailing.revenue, sources: rows });
        evidence.push({ key: 'pnl:ebitda', label: `Trailing EBITDA (${trailing.from}–${trailing.to})`, value: trailing.ebitda, sources: rows });
      }
      for (const metric of metrics.metrics) {
        if (metric.unit !== 'MONEY' || metric.value === null || metric.sourceCount === 0) continue;
        evidence.push({ key: `metric:${metric.key}`, label: metric.label, value: metric.value, sources: [{ kind: 'METRIC', label: `${metric.label} (${metric.sourceCount} rows imported)`, documentId: null, pageNumber: null, evidenceItemIds: [...(metric.evidenceIds ?? [])] }] });
      }
      const pushback: PushbackInput[] = all.items
        .filter((finding) => finding.status !== 'REJECTED' && finding.direction === -1)
        .map((finding) => ({ findingId: finding.id, title: finding.title, domain: finding.domain, pricedRisk: finding.pricedRisk ? { type: finding.pricedRisk.type, currency: finding.pricedRisk.currency, low: finding.pricedRisk.low, high: finding.pricedRisk.high } : null, sources: sourcesOf(finding) }));
      const strengths: StrengthInput[] = [
        ...all.items.filter((finding) => finding.status === 'ACCEPTED' && finding.direction === 1).map((finding): StrengthInput => ({ kind: 'FINDING', id: finding.id, title: finding.title, domain: finding.domain, sources: sourcesOf(finding) })),
        ...claims.items
          .filter((claim) => claim.status === 'VERIFIED')
          .map((claim): StrengthInput => ({ kind: 'CLAIM', id: claim.id, title: claim.statement.slice(0, 300), domain: null, sources: claim.evidenceItemIds.length ? [{ kind: 'CLAIM', label: `Verified in the claims register (${claim.evidenceItemIds.length} records)`, documentId: null, pageNumber: null, evidenceItemIds: claim.evidenceItemIds }] : [] })),
      ];
      const items = await balanceSheetItems.list(tx, dealId);
      const balanceSheetSources = Object.fromEntries(items.map((item) => [item.id, [pageSource(item.citation, names)]]));
      const located = await this.locate(tx, dealId, [...evidence.flatMap((figure) => figure.sources), ...pushback.flatMap((point) => point.sources), ...strengths.flatMap((strength) => strength.sources)]);
      const outcome = priceGuidance({
        currency,
        runs,
        evidence: evidence.map((figure) => ({ ...figure, sources: figure.sources.map(located) })),
        pushback: pushback.map((point) => ({ ...point, sources: point.sources.map(located) })),
        strengths: strengths.map((strength) => ({ ...strength, sources: strength.sources.map(located) })),
        balanceSheetSources,
      });
      const id = newId();
      await tx.sellerGuidanceRun.create({
        data: {
          id,
          organizationId: tenant.organizationId,
          dealId,
          engineVersion: SELLER_GUIDANCE_ENGINE_VERSION,
          outcome: 'unavailable' in outcome ? outcome.unavailable : 'READY',
          derivedFrom: runs.map((run) => ({ scenarioId: run.scenarioId, scenarioName: run.scenarioName, runId: run.runId, ranAt: run.ranAt })),
          // No guidance stays SQL NULL (the column's default), never a JSON null.
          ...('unavailable' in outcome ? {} : { guidance: outcome as unknown as Prisma.InputJsonValue }),
          runBy: tenant.userId,
        },
      });
      await this.audit(tx, tenant, dealId, 'seller.guidance_run', 'seller_guidance_run', id, requestId);
    });
    return this.view(tenant, dealId, requestId);
  }

  async setPosture(tenant: TenantContext, dealId: string, body: SetPostureBody, requestId: string): Promise<SellerView> {
    await this.require(tenant, dealId, canEdit, 'seller.posture_set', requestId);
    await withTenant(this.prisma, tenant, async (tx) => {
      const id = newId();
      await tx.sellerPosture.create({ data: { id, organizationId: tenant.organizationId, dealId, posture: body.posture, setBy: tenant.userId } });
      await this.audit(tx, tenant, dealId, 'seller.posture_set', 'seller_posture', id, requestId);
    });
    return this.view(tenant, dealId, requestId);
  }

  /**
   * The seller picks a sell-fast move: it becomes the next version of the seller-facing position, its
   * asking price through the valuation bridge, stamped with the posture and the guidance it came from.
   */
  async choose(tenant: TenantContext, dealId: string, moveKey: SellerMoveKind, requestId: string): Promise<SellerView> {
    await this.require(tenant, dealId, canEdit, 'seller.position_proposed', requestId);
    await withTenant(this.prisma, tenant, async (tx) => {
      const posture = await tx.sellerPosture.findFirst({ where: { dealId }, orderBy: [{ setAt: 'desc' }, { id: 'desc' }] });
      if (posture?.posture !== 'SELL_FAST') throw new UnprocessableEntityException({ code: 'SELL_FAST_REQUIRED' });
      const run = await this.latestRun(tx, dealId);
      if (!run?.guidance) throw new UnprocessableEntityException({ code: 'GUIDANCE_REQUIRED' });
      const move: SellFastMove | undefined = sellFastMoves(run.guidance).find((candidate) => candidate.key === moveKey);
      if (!move) throw new UnprocessableEntityException({ code: 'MOVE_NOT_OFFERED' });
      const bridge = moveBridge(run.guidance, move.key, move.concession.value);
      const latest = await tx.sellerPosition.findFirst({ where: { dealId }, orderBy: { version: 'desc' }, select: { version: true } });
      const id = newId();
      await tx.sellerPosition.create({
        data: {
          id,
          organizationId: tenant.organizationId,
          dealId,
          version: (latest?.version ?? 0) + 1,
          posture: 'SELL_FAST',
          moveKey: move.key,
          guidanceRunId: run.id,
          terms: move.terms.map((term) => ({ ...term })) as unknown as Prisma.InputJsonValue,
          bridge: bridge.lines.map((line) => ({ kind: line.kind, label: line.label, amount: line.amount })) as unknown as Prisma.InputJsonValue,
          createdBy: tenant.userId,
        },
      });
      await this.audit(tx, tenant, dealId, 'seller.position_proposed', 'seller_position', id, requestId);
    });
    return this.view(tenant, dealId, requestId);
  }

  /** Draft the justification pack from the stored guidance and the pact's figures: every line cited, or labelled a claim. */
  async draftPack(tenant: TenantContext, dealId: string, requestId: string): Promise<SellerView> {
    const { currency } = await this.require(tenant, dealId, canEdit, 'seller.pack_drafted', requestId);
    const [claims, metrics] = await Promise.all([this.phases.claims(tenant, dealId, requestId), this.metrics.packMetrics(tenant, dealId, requestId)]);
    await withTenant(this.prisma, tenant, async (tx) => {
      const run = await this.latestRun(tx, dealId);
      if (!run?.guidance) throw new UnprocessableEntityException({ code: 'GUIDANCE_REQUIRED' });
      const [posture, position] = await Promise.all([
        tx.sellerPosture.findFirst({ where: { dealId }, orderBy: [{ setAt: 'desc' }, { id: 'desc' }], select: { posture: true } }),
        tx.sellerPosition.findFirst({ where: { dealId }, orderBy: { version: 'desc' } }),
      ]);
      const guidance = run.guidance;
      const money = (value: string) => formatMoney({ amount: value, currency });
      const items: PackItem[] = [];
      const cited = (key: string, section: PackItem['section'], text: string, anchor: string, figure: { support: 'EVIDENCE' | 'CLAIM'; sources: readonly SellerSource[] }) =>
        items.push({ key, section, text, anchor, support: figure.support === 'EVIDENCE' && figure.sources.length > 0 ? 'EVIDENCE' : 'CLAIM', sources: figure.support === 'EVIDENCE' ? figure.sources.slice(0, MAX_SOURCES) : [], citationRemoved: false, edited: false });
      // The ask, as the seller puts it to a buyer: never how the seller got there.
      const ask = recommendedFigure(guidance, (posture?.posture as SellerPosture | undefined) ?? null, position ? this.positionView(position, new Map()) : null, run.id);
      const restSources = ask.restsOn.flatMap((key) => guidance.inputs.find((figure) => figure.key === key)?.sources ?? []);
      cited('headline:ask', 'HEADLINE', `Asking price: ${money(ask.value)}.`, money(ask.value), { support: ask.support, sources: restSources });
      for (const figure of guidance.inputs.filter((entry) => entry.key.startsWith(`${guidance.topRunId}:`) && entry.unit === 'MONEY' && entry.support === 'EVIDENCE' && !entry.key.includes(':finding:'))) {
        const label = figure.label.replace(/ \([^)]*\)$/, '');
        cited(`headline:${figure.key}`, 'HEADLINE', `${label}: ${money(figure.value)}.`, money(figure.value), figure);
      }
      for (const figure of guidance.inputs.filter((entry) => entry.key.startsWith(`${guidance.topRunId}:`) && entry.unit === 'RATE')) {
        const label = figure.label.replace(/ \([^)]*\)$/, '');
        cited(`headline:${figure.key}`, 'HEADLINE', `${label}: ${percent(figure.value)}.`, percent(figure.value), figure);
      }
      for (const metric of metrics.metrics) {
        if (metric.unit !== 'RATIO' || metric.value === null || metric.sourceCount === 0 || !/growth|cagr/i.test(metric.key)) continue;
        const source: SellerSource = { kind: 'METRIC', label: `${metric.label} (${metric.sourceCount} rows imported)`, documentId: null, pageNumber: null, evidenceItemIds: [...(metric.evidenceIds ?? [])] };
        cited(`growth:${metric.key}`, 'GROWTH', `${metric.label}: ${percent(metric.value)}${metric.coverage ? ` (${metric.coverage.replace(/:.*$/, '')})` : ''}.`, percent(metric.value), { support: 'EVIDENCE', sources: [source] });
      }
      const imported = await loadImportedPnl(tx, dealId);
      const trailing = trailingPnl(imported.periods);
      if (!('unavailable' in trailing) && !new D(trailing.revenue).isZero()) {
        const rows: SellerSource[] = [{ kind: 'IMPORT_ROWS', label: `Imported P&L (${trailing.evidenceIds.length} rows, ${trailing.from}–${trailing.to})`, documentId: null, pageNumber: null, evidenceItemIds: trailing.evidenceIds.slice(0, 500) }];
        const margin = percent(new D(trailing.ebitda).dividedBy(trailing.revenue).toString());
        cited('quality:margin', 'QUALITY', `EBITDA margin of ${margin} on trailing revenue of ${money(trailing.revenue)} (${trailing.from}–${trailing.to}).`, margin, { support: 'EVIDENCE', sources: rows });
      }
      for (const strength of guidance.strengths) cited(`strength:${strength.id}`, 'STRENGTH', `${strength.title}.`, strength.title, { support: strength.sources.length > 0 ? 'EVIDENCE' : 'CLAIM', sources: strength.sources });
      // The seller's own assertions travel too, labelled claims; a contradicted claim never does.
      for (const claim of claims.items.filter((entry) => entry.status === 'UNVERIFIED')) cited(`claim:${claim.id}`, 'STRENGTH', claim.statement.slice(0, 300), claim.statement.slice(0, 300), { support: 'CLAIM', sources: [] });
      const located = await this.locate(tx, dealId, items.flatMap((item) => item.sources));
      const latest = await tx.sellerPackDraft.findFirst({ where: { dealId }, orderBy: { version: 'desc' }, select: { version: true } });
      const id = newId();
      await tx.sellerPackDraft.create({ data: { id, organizationId: tenant.organizationId, dealId, version: (latest?.version ?? 0) + 1, guidanceRunId: run.id, items: ordered(items.map((item) => ({ ...item, sources: item.sources.map(located) }))) as unknown as Prisma.InputJsonValue, createdBy: tenant.userId } });
      await this.audit(tx, tenant, dealId, 'seller.pack_drafted', 'seller_pack_draft', id, requestId);
    });
    return this.view(tenant, dealId, requestId);
  }

  /** The seller's edits, as the next version: a citation survives an edit only while the text still states what it vouched for. */
  async editPack(tenant: TenantContext, dealId: string, body: EditPackBody, requestId: string): Promise<SellerView> {
    await this.require(tenant, dealId, canEdit, 'seller.pack_edited', requestId);
    await withTenant(this.prisma, tenant, async (tx) => {
      const latest = await tx.sellerPackDraft.findFirst({ where: { dealId }, orderBy: { version: 'desc' } });
      if (!latest) throw new NotFoundException();
      if (latest.version !== body.expectedVersion) throw new ConflictException();
      const edits = new Map(body.items.map((item) => [item.key, item.text]));
      const removed = new Set(body.removed);
      const current = latest.items as unknown as PackItem[];
      if ([...edits.keys(), ...removed].some((key) => !current.some((item) => item.key === key))) throw new UnprocessableEntityException({ code: 'UNKNOWN_PACK_ITEM' });
      const next = [
        ...current.filter((item) => !removed.has(item.key)).map((item) => (edits.has(item.key) ? editPackItem(item, edits.get(item.key) as string) : item)),
        ...body.added.map((entry) => sellerPackItem(`own:${newId()}`, entry.section, entry.text)),
      ];
      const id = newId();
      await tx.sellerPackDraft.create({ data: { id, organizationId: tenant.organizationId, dealId, version: latest.version + 1, guidanceRunId: latest.guidanceRunId, items: ordered(next) as unknown as Prisma.InputJsonValue, createdBy: tenant.userId } });
      await this.audit(tx, tenant, dealId, 'seller.pack_edited', 'seller_pack_draft', id, requestId);
    });
    return this.view(tenant, dealId, requestId);
  }

  /** The latest draft as a PDF for handing to buyers: every line with its source, or its claim label. */
  async exportPack(tenant: TenantContext, dealId: string, requestId: string): Promise<{ bytes: Uint8Array; fileName: string }> {
    const { name } = await this.require(tenant, dealId, canRead, 'seller.pack_exported', requestId);
    const brand = await documentBrand(this.prisma, this.store, tenant);
    return withTenant(this.prisma, tenant, async (tx) => {
      const draft = await tx.sellerPackDraft.findFirst({ where: { dealId }, orderBy: { version: 'desc' } });
      if (!draft) throw new NotFoundException();
      const [organization, author] = await Promise.all([
        tx.organization.findUnique({ where: { id: tenant.organizationId }, select: { name: true } }),
        tx.user.findUnique({ where: { id: tenant.userId }, select: { displayName: true } }),
      ]);
      const listing = await tx.dealListing.findFirst({ where: { dealId }, select: { codename: true, visibility: true } });
      // An anonymous sale keeps its codename on the pack it hands out.
      const title = listing?.visibility === 'ANONYMOUS' && listing.codename ? listing.codename : name;
      const pdf = await sellerPackPdf(draft.items as unknown as PackItem[], { title, organizationName: organization?.name ?? 'The seller', version: draft.version, generatedAt: new Date(), generatedByName: author?.displayName ?? 'the seller', dataAsOf: draft.createdAt, brand });
      await this.audit(tx, tenant, dealId, 'seller.pack_exported', 'seller_pack_draft', draft.id, requestId);
      return { bytes: pdf.bytes, fileName: `justification-pack-v${draft.version}.pdf` };
    });
  }

  private async latestRun(tx: TransactionClient, dealId: string): Promise<StoredRun | null> {
    const row = await tx.sellerGuidanceRun.findFirst({ where: { dealId }, orderBy: [{ runAt: 'desc' }, { id: 'desc' }] });
    if (!row) return null;
    return { id: row.id, runAt: row.runAt, runBy: row.runBy, outcome: row.outcome, derivedFrom: row.derivedFrom as StoredRun['derivedFrom'], guidance: (row.guidance as unknown as PriceGuidance | null) ?? null };
  }

  /** Stale when a scenario has been run since: the guidance waits for the seller to run it again. */
  private async stale(tx: TransactionClient, dealId: string, run: StoredRun): Promise<boolean> {
    // bounded: the latest runs of one pact's scenarios (tens)
    const runs = await tx.valuationRun.findMany({ where: { dealId, persona: null }, orderBy: [{ ranAt: 'desc' }, { id: 'desc' }], select: { id: true, scenarioId: true }, take: 500 });
    const latest = new Map<string, string>();
    for (const entry of runs) if (!latest.has(entry.scenarioId)) latest.set(entry.scenarioId, entry.id);
    const stamped = new Set(run.derivedFrom.map((entry) => entry.runId));
    return latest.size !== stamped.size || [...latest.values()].some((id) => !stamped.has(id));
  }

  private async names(tx: TransactionClient, ids: readonly (string | undefined)[]): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    // bounded: the few people named on one view
    const rows = wanted.length ? await tx.user.findMany({ where: { id: { in: wanted } }, select: { id: true, displayName: true } }) : [];
    return new Map(rows.map((row) => [row.id, row.displayName]));
  }

  /**
   * Imported records named where they come from: the file and its rows (`t12.csv, rows 2–13`), from each
   * record's citation, so a cited line says which source document it rests on. Already-located sources are kept.
   */
  private async locate(tx: TransactionClient, dealId: string, sources: readonly SellerSource[]): Promise<(source: SellerSource) => SellerSource> {
    const ids = [...new Set(sources.filter((source) => source.kind !== 'DOCUMENT_PAGE' && !source.label.includes(', data row')).flatMap((source) => source.evidenceItemIds))].slice(0, 2000);
    // bounded: the citations of at most 2,000 records, one each for an imported row
    const rows = ids.length ? await tx.citation.findMany({ where: { dealId, evidenceItemId: { in: ids } }, select: { evidenceItemId: true, locator: true }, take: 4000 }) : [];
    const at = new Map<string, { file: string; row: number }>();
    for (const row of rows) {
      const locator = row.locator as { kind?: string; dataset?: string; row?: number } | null;
      if (locator?.kind === 'csv_row' && typeof locator.row === 'number' && locator.dataset) at.set(row.evidenceItemId, { file: locator.dataset.split('/').pop() ?? locator.dataset, row: locator.row });
    }
    return (source) => {
      if (source.kind === 'DOCUMENT_PAGE' || source.label.includes(', data row')) return source;
      const byFile = new Map<string, number[]>();
      for (const id of source.evidenceItemIds) {
        const place = at.get(id);
        if (place) byFile.set(place.file, [...(byFile.get(place.file) ?? []), place.row]);
      }
      if (byFile.size === 0) return source;
      const where = [...byFile].map(([file, numbers]) => {
        const sorted = [...numbers].sort((a, b) => a - b);
        const first = sorted[0] as number;
        const last = sorted[sorted.length - 1] as number;
        return `${file}, ${sorted.length === 1 ? `data row ${first}` : last - first + 1 === sorted.length ? `data rows ${first}–${last}` : `${sorted.length} data rows from ${first} to ${last}`}`;
      });
      return { ...source, label: `${source.label}: ${where.join('; ')}` };
    };
  }

  private async documentNames(tx: TransactionClient, dealId: string): Promise<Map<string, string>> {
    // bounded: the pact's readable documents, capped
    const rows = await tx.document.findMany({ where: { dealId, status: 'AVAILABLE' }, select: { id: true, fileName: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 1000 });
    return new Map(rows.map((row) => [row.id, row.fileName]));
  }

  private findingSources(finding: Finding, names: Map<string, string>): SellerSource[] {
    const pages = finding.evidence.flatMap((link) => (link.documentCitation ? [pageSource(link.documentCitation, names)] : []));
    const unique = [...new Map(pages.map((page) => [`${page.documentId}:${page.pageNumber}`, page])).values()];
    const records = finding.evidence.flatMap((link) => (link.evidenceItemId ? [link.evidenceItemId] : []));
    const rows: SellerSource[] = records.length ? [{ kind: 'FINDING', label: `${finding.title}: ${records.length} record${records.length === 1 ? '' : 's'}`, documentId: null, pageNumber: null, evidenceItemIds: records }] : [];
    return [...unique, ...rows].slice(0, MAX_SOURCES);
  }

  private guidanceView(guidance: PriceGuidance) {
    return {
      currency: guidance.currency,
      top: figureView(guidance.top),
      floor: figureView(guidance.floor),
      midpoint: figureView(guidance.midpoint),
      inputs: guidance.inputs.map(figureView),
      strengths: guidance.strengths.map((strength) => ({ kind: strength.kind, id: strength.id, title: strength.title, domain: strength.domain, sources: strength.sources.map(sourceView) })),
      pushback: guidance.pushback.map((point) => ({ findingId: point.findingId, title: point.title, domain: point.domain, exposure: point.exposure ? figureView(point.exposure) : null, response: { kind: point.response.kind, text: point.response.text, sources: point.response.sources.map(sourceView) } })),
    };
  }

  private positionView(row: { id: string; version: number; posture: string; moveKey: string; guidanceRunId: string; terms: unknown; bridge: unknown; createdBy: string; createdAt: Date }, names: Map<string, string>): SellerPositionView {
    return {
      id: row.id,
      version: row.version,
      posture: row.posture as SellerPosture,
      moveKey: row.moveKey as SellerMoveKind,
      guidanceRunId: row.guidanceRunId,
      terms: row.terms as SellerPositionView['terms'],
      bridge: row.bridge as SellerPositionView['bridge'],
      createdByName: names.get(row.createdBy) ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private packView(row: { id: string; version: number; guidanceRunId: string; items: unknown; createdBy: string; createdAt: Date }, names: Map<string, string>): SellerPackView {
    return { id: row.id, version: row.version, guidanceRunId: row.guidanceRunId, items: (row.items as PackItem[]).map((item) => ({ ...item, sources: item.sources.map(sourceView) })), createdByName: names.get(row.createdBy) ?? null, createdAt: row.createdAt.toISOString() };
  }
}

const sourceView = (source: SellerSource) => ({ kind: source.kind, label: source.label, documentId: source.documentId, pageNumber: source.pageNumber, evidenceItemIds: [...source.evidenceItemIds] });
const figureView = (figure: GuidanceFigure): GuidanceFigureView => ({ ...figure, sources: figure.sources.map(sourceView), restsOn: [...figure.restsOn] });
const pageSource = (citation: Pick<DocumentCitation, 'documentId' | 'pageNumber'>, names: Map<string, string>): SellerSource => ({ kind: 'DOCUMENT_PAGE', label: `${names.get(citation.documentId) ?? 'Document'}, page ${citation.pageNumber}`, documentId: citation.documentId, pageNumber: citation.pageNumber, evidenceItemIds: [] });
const ordered = (items: readonly PackItem[]) => [...items].sort((a, b) => PACK_SECTIONS.indexOf(a.section) - PACK_SECTIONS.indexOf(b.section));

/**
 * What to ask under the posture: the top when maximizing, the midpoint when balanced, and under sell fast
 * the chosen move's price (from this guidance), or the midpoint until a move is chosen.
 */
function recommendedFigure(guidance: PriceGuidance, posture: SellerPosture | null, position: SellerPositionView | null, runId: string | null): GuidanceFigure {
  const ask = SELLER_POSTURE_ASK[posture ?? 'MAXIMIZE_PRICE'];
  if (ask === 'TOP') return { ...guidance.top, key: 'recommended', label: 'Recommended ask' };
  if (ask === 'MOVE' && position && position.posture === 'SELL_FAST' && position.guidanceRunId === runId) {
    const move = sellFastMoves(guidance).find((candidate) => candidate.key === position.moveKey);
    if (move) return { ...move.price, key: 'recommended', label: 'Recommended ask' };
  }
  return { ...guidance.midpoint, key: 'recommended', label: 'Recommended ask' };
}
