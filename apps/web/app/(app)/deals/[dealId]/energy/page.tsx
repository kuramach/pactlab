import type { Page } from '@pactlab/contracts';
import { ENERGY_ITEM_KINDS, ENERGY_ITEM_REGISTRY, type EnergyItemKind, formatAmount } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, DataTable, THead, Tr, Th, TBody, Td } from '@pactlab/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../../../../_components/pager';
import { formatRatio } from '../../../metrics/_lib/format';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { Slots } from '../../_lib/slots';
import { ApiState } from '../../_lib/states';
import { addItem, decideItem, readDocument, runChecks } from './actions';

interface Source {
  documentId: string;
  documentName: string | null;
  pageNumber: number;
  quote: string;
}
interface EnergyView {
  guardrail: string;
  noInventedFigures: string;
  version: string;
  currency: string;
  canEdit: boolean;
  register: { plants: number; interests: number; leases: number; productionLines: number; scheduleLines: number; confirmedEntries: number; corroboratedEntries: number; proposedEntries: number };
  production: { analysisDate: string | null; interestTrailingBoe: string; interestPriorBoe: string; interestDecline: string | null; interestTrailingRevenue: string; plantTrailingRevenue: string; contractedShare: string | null; capacityMw: string; capacityKw: string; conventions: string[] };
  reserves: { reportOnFile: boolean; categories: { category: string; label: string; volume: string | null; value: string | null }[]; assumedDecline: { percent: string; source: Source | null } | null; actualDecline: string | null; mismatch: boolean; thresholdPoints: string };
  decimals: { checked: number; errors: { interestId: string; name: string; leaseId: string; stated: string; computed: string; direction: 'OVERPAID' | 'UNDERPAID'; yearly: string }[]; conventions: string[] };
  leases: { analysisDate: string | null; holdYears: number; holdSource: 'CHOSEN' | 'STATED' | 'DEFAULT'; holdEnds: string | null; totalAcres: string; exposedAcres: string; share: string | null; material: boolean; threshold: string; exposed: { leaseId: string; netAcres: string; expiresOn: string }[]; exposedCount: number; lapsed: string[]; conventions: string[] };
  ppa: { plantId: string; name: string; expiresOn: string; counterparty: string | null; trailingRevenue: string; contractedRevenue: string; contractedShare: string | null }[];
  liabilities: {
    lines: { kind: string; label: string; assetId: string | null; assetName: string | null; estimate: string; booked: string; gap: string; status: 'UNBOOKED' | 'SHORTFALL' | 'COVERED'; sources: Source[] }[];
    bookedTotal: string;
    estimateTotal: string;
    bookedOnly: { kind: string; assetId: string | null; description: string | null; booked: string }[];
    aroMargin: string;
    conventions: string[];
  };
  documents: { id: string; fileName: string; category: string | null; energy: boolean }[];
  /** The securitization lens (T-217): null when the pact's lens selection has it off. */
  securitization: Securitization | null;
}
interface Securitization {
  structures: {
    structureId: string;
    noteAmount: string;
    ineligible: { category: string; volume: string | null; value: string | null }[];
    advance: { rate: string | null; pdpValue: string; limit: string; above: boolean; source: Source | null } | null;
    coverage: { cashFlow: string; debtService: string; dscr: string | null; minimum: string; below: boolean } | null;
    concentration: { dimension: 'field' | 'operator' | 'basin'; largest: { name: string; share: string | null } | null; missing: number; limit: string | null; limitSource: 'STATED' | 'DEFAULT'; breach: boolean }[];
    hedging: { hedges: number; cover: string | null; requiredShare: string | null; requiredMonths: number; shortCover: boolean; shortTenor: boolean };
    exit: { absProceeds: { net: string }; outrightSale: { scenarioId: string; scenarioName: string; runId: string; ranAt: string; enterpriseValue: string; currency: string }[] };
  }[];
  conventions: string[];
  comparisonNote: string;
}
interface AssetRow {
  assetId: string;
  family: 'PLANT' | 'INTEREST';
  name: string;
  plant: { fuel: string; capacityMw: string; commissionedYear: number | null; reportedCapacityFactor: string | null; computedCapacityFactor: string | null; ppaCounterparty: string | null; ppaExpiresOn: string | null; contractedShare: string | null } | null;
  interest: { type: string; legalDescription: string | null; leaseId: string; operator: string | null; share: string; divisionOrderNri: string | null; recomputedNri: string | null; decimalOff: boolean; heldByProduction: boolean | null; leaseExpiresOn: string | null; trailingBoe: string; decline: string | null } | null;
  trailingRevenue: string;
}
interface Item {
  id: string;
  kind: EnergyItemKind;
  kindLabel: string;
  asset: string | null;
  detail: string | null;
  value: string;
  status: 'PROPOSED' | 'CONFIRMED' | 'REJECTED';
  origin: 'AI' | 'PERSON';
  citation: Source & { valid: boolean };
}

const outcomeMessage = (outcome: string | undefined, t: I18n): Record<string, string> => {
  const c = t.m.energy;
  const read = outcome?.match(/^ok-read-(\d+)-(\d+)$/);
  if (read) return { [read[0]]: t.plural(Number(read[1]), c.readDone, { dropped: read[2] !== '0' ? t.fill(c.dropped, { count: read[2] ?? '0' }) : '' }) };
  const checks = outcome?.match(/^ok-checks-(\d+)$/);
  if (checks) return { [checks[0]]: t.plural(Number(checks[1]), c.checksRan) };
  return c.outcomes;
};
const grouped = (value: string) => {
  const negative = value.startsWith('-');
  const [whole = '', fraction] = value.replace('-', '').split('.');
  return `${negative ? '−' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction && /[1-9]/.test(fraction) ? `.${fraction}` : ''}`;
};
const percent = (fraction: string | null) => formatRatio(fraction);
const inputClass = 'rounded-md border border-border bg-background px-2 py-1 text-sm';

/**
 * Energy generation & rights (T-142): the plant and interest register, production and the decline
 * against the reserve report, reserves as the report states them, division-order decimals, lease
 * expiry, PPA coverage and the liability model — all from imports, the entries a person confirmed
 * from reports and cited document sentences. Diligence support only; the buyer's own side.
 */
export default async function EnergyPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.energy;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = typeof search['outcome'] === 'string' ? search['outcome'] : undefined;
  const holdRaw = typeof search['hold'] === 'string' ? search['hold'] : '';
  const hold = /^\d{1,2}$/.test(holdRaw) && Number(holdRaw) >= 1 && Number(holdRaw) <= 30 ? holdRaw : '';
  const holdQuery = hold ? `holdYears=${hold}` : '';
  const assetsAt = readPage(search, 'assets');
  const entriesAt = readPage(search, 'entries');
  const [result, assets, entries, proposedResult] = await Promise.all([
    apiGet<EnergyView>(`/v1/deals/${dealId}/energy${holdQuery ? `?${holdQuery}` : ''}`),
    apiGet<Page<AssetRow>>(`/v1/deals/${dealId}/energy/assets?${[holdQuery, pageApiQuery(assetsAt, 25)].filter(Boolean).join('&')}`),
    apiGet<Page<Item>>(`/v1/deals/${dealId}/energy/items?${pageApiQuery(entriesAt, 25)}`),
    apiGet<Page<Item>>(`/v1/deals/${dealId}/energy/items?status=PROPOSED&limit=50`),
  ]);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const money = (value: string | null) => (value === null ? '—' : formatAmount(value, view.currency, { fraction: 'trim' }));
  const base = `/deals/${dealId}/energy`;
  const proposed = proposedResult.kind === 'ok' ? proposedResult.data.items : [];
  const cite = (source: Source) => (
    <Link key={`${source.documentId}:${source.pageNumber}:${source.quote}`} className="underline" href={`/deals/${dealId}/documents?documentId=${source.documentId}&page=${source.pageNumber}`}>
      {source.documentName ?? c.document} {t.fill(c.page, { page: source.pageNumber })}
    </Link>
  );
  const itemSource = (item: Item) => (
    <span className="text-muted-foreground">
      {cite(item.citation)}: “{item.citation.quote}” {item.citation.valid ? null : <Badge variant="danger">{c.quoteGone}</Badge>}
    </span>
  );
  const reading = (item: Item) => {
    const definition = ENERGY_ITEM_REGISTRY[item.kind];
    const value = definition.value === 'PERCENT' ? t.fill(c.units.percent, { value: item.value }) : definition.value === 'VOLUME' ? t.fill(c.units.mboe, { value: grouped(item.value) }) : money(item.value);
    return [item.asset, item.detail, value].filter(Boolean).join(' · ');
  };

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={outcomeMessage(outcome, t)} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.guardrailLead}</strong> {view.guardrail} {view.noInventedFigures} {c.visibility}
      </p>

      <Section title={c.production.title}>
        {view.production.analysisDate === null ? (
          <p className="text-muted-foreground">{c.production.none}</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-4">
              <Figure label={c.production.netCapacity} value={t.fill(c.units.mw, { value: grouped(view.production.capacityMw) })} />
              <Figure label={t.fill(c.production.plantRevenue, { date: view.production.analysisDate })} value={money(view.production.plantTrailingRevenue)} />
              <Figure label={c.production.coverage} value={percent(view.production.contractedShare)} />
              <Figure label={c.production.interestProduction} value={t.fill(c.units.boe, { value: grouped(view.production.interestTrailingBoe) })} />
              <Figure label={c.production.priorYear} value={t.fill(c.units.boe, { value: grouped(view.production.interestPriorBoe) })} />
              <Figure label={c.production.decline} value={percent(view.production.interestDecline)} />
              <Figure label={c.production.interestRevenue} value={money(view.production.interestTrailingRevenue)} />
              <Figure label={c.production.capacityKw} value={grouped(view.production.capacityKw)} />
            </dl>
            {view.ppa.length ? (
              <p>
                <Badge variant="danger">{c.production.ppaCliff}</Badge>{' '}
                {t.fill(c.production.ppaLine, {
                  cliffs: view.ppa
                    .map((cliff) => t.fill(c.production.ppaCliffItem, { name: cliff.name, counterparty: cliff.counterparty ? t.fill(c.production.ppaWith, { counterparty: cliff.counterparty }) : '', date: cliff.expiresOn, share: percent(cliff.contractedShare), revenue: money(cliff.contractedRevenue) }))
                    .join('; '),
                })}
              </p>
            ) : (
              <p className="text-muted-foreground">{t.fill(c.production.ppaNone, { years: view.leases.holdYears })}</p>
            )}
            <Conventions label={c.conventions} items={view.production.conventions} />
          </>
        )}
      </Section>

      <Section title={c.reserves.title}>
        {!view.reserves.reportOnFile ? (
          <p>
            <Badge variant="danger">{c.reserves.noReport}</Badge> {c.reserves.noReportBody}
          </p>
        ) : null}
        <DataTable label={c.reserves.caption}>
          <THead>
            <Tr>
              <Th>{c.reserves.category}</Th>
              <Th numeric>{c.reserves.net}</Th>
              <Th numeric>{c.reserves.discounted}</Th>
            </Tr>
          </THead>
          <TBody>
            {view.reserves.categories.map((category) => (
              <Tr key={category.category}>
                <Td>
                  {category.category} <span className="text-xs text-muted-foreground">{category.label}</span>
                </Td>
                <Td numeric>{category.volume === null ? c.reserves.notConfirmed : t.fill(c.units.mboe, { value: grouped(category.volume) })}</Td>
                <Td numeric>{category.value === null ? c.reserves.notConfirmed : money(category.value)}</Td>
              </Tr>
            ))}
          </TBody>
        </DataTable>
        <p>
          <Slots
            text={c.reserves.decline}
            slots={{
              badge: view.reserves.mismatch ? <Badge variant="danger">{c.reserves.mismatch}</Badge> : <Badge variant="reviewed">{t.fill(c.reserves.within, { points: view.reserves.thresholdPoints })}</Badge>,
              actual: percent(view.reserves.actualDecline),
              assumed: view.reserves.assumedDecline ? t.fill(c.units.percent, { value: view.reserves.assumedDecline.percent }) : c.reserves.unstated,
              source: view.reserves.assumedDecline?.source ? <> ({cite(view.reserves.assumedDecline.source)})</> : '',
            }}
          />
        </p>
      </Section>

      <Section title={c.liabilities.title}>
        {view.liabilities.lines.length === 0 ? <p className="text-muted-foreground">{c.liabilities.none}</p> : null}
        {view.liabilities.lines.length ? (
          <DataTable label={c.liabilities.caption}>
            <THead>
              <Tr>
                <Th>{c.liabilities.obligation}</Th>
                <Th numeric>{c.liabilities.estimate}</Th>
                <Th numeric>{c.liabilities.booked}</Th>
                <Th numeric>{c.liabilities.gap}</Th>
                <Th>{c.liabilities.status}</Th>
                <Th>{c.liabilities.source}</Th>
              </Tr>
            </THead>
            <TBody>
              {view.liabilities.lines.map((line) => (
                <Tr key={`${line.kind}:${line.assetId ?? ''}`}>
                  <Td>
                    {line.label} <span className="text-xs text-muted-foreground">{line.assetName ?? c.liabilities.portfolio}</span>
                  </Td>
                  <Td numeric>{money(line.estimate)}</Td>
                  <Td numeric>{money(line.booked)}</Td>
                  <Td numeric>{money(line.gap)}</Td>
                  <Td>{line.status === 'COVERED' ? c.liabilities.statuses.COVERED : <Badge variant="danger">{c.liabilities.statuses[line.status]}</Badge>}</Td>
                  <Td className="flex flex-wrap gap-2">{line.sources.map(cite)}</Td>
                </Tr>
              ))}
            </TBody>
          </DataTable>
        ) : null}
        <p className="text-muted-foreground">
          {t.fill(c.liabilities.summary, { booked: money(view.liabilities.bookedTotal), lines: view.register.scheduleLines, unestimated: view.liabilities.bookedOnly.length, margin: percent(view.liabilities.aroMargin) })}
        </p>
        <Conventions label={c.conventions} items={view.liabilities.conventions} />
      </Section>

      <Section title={c.leases.title}>
        <form className="flex flex-wrap items-end gap-2" action={base}>
          <label className="flex flex-col gap-1 text-xs font-medium">
            {c.leases.hold}
            <input name="hold" defaultValue={hold || String(view.leases.holdYears)} inputMode="numeric" className={`${inputClass} w-24`} />
          </label>
          <Button type="submit" size="sm" variant="outline">
            {c.leases.recompute}
          </Button>
          <span className="text-xs text-muted-foreground">{t.fill(c.leases.using, { source: c.leases.holdSources[view.leases.holdSource], years: view.leases.holdYears, end: view.leases.holdEnds ?? '—' })}</span>
        </form>
        <p>
          <Slots
            text={c.leases.exposure}
            slots={{
              badge: view.leases.material ? <Badge variant="danger">{c.leases.material}</Badge> : <Badge variant="reviewed">{t.fill(c.leases.below, { threshold: percent(view.leases.threshold) })}</Badge>,
              share: <strong>{percent(view.leases.share)}</strong>,
              exposed: grouped(view.leases.exposedAcres),
              total: grouped(view.leases.totalAcres),
              list: view.leases.exposed.length ? t.fill(c.leases.exposedList, { list: view.leases.exposed.map((lease) => t.fill(c.leases.exposedItem, { leaseId: lease.leaseId, acres: grouped(lease.netAcres), date: lease.expiresOn })).join('; ') }) : '',
              lapsed: view.leases.lapsed.length ? t.fill(c.leases.lapsed, { list: view.leases.lapsed.join(', ') }) : '',
            }}
          />
        </p>
        {view.decimals.errors.length ? (
          <DataTable label={t.fill(c.leases.decimalsCaption, { errors: view.decimals.errors.length, checked: view.decimals.checked })}>
            <caption className="text-left text-xs font-bold uppercase tracking-wide text-muted-foreground">{t.fill(c.leases.decimalsCaption, { errors: view.decimals.errors.length, checked: view.decimals.checked })}</caption>
            <THead>
              <Tr>
                <Th>{c.leases.interest}</Th>
                <Th numeric>{c.leases.divisionOrder}</Th>
                <Th numeric>{c.leases.leaseChain}</Th>
                <Th>{c.leases.direction}</Th>
                <Th numeric>{c.leases.aYear}</Th>
              </Tr>
            </THead>
            <TBody>
              {view.decimals.errors.map((check) => (
                <Tr key={check.interestId}>
                  <Td>
                    {check.name} <span className="text-xs text-muted-foreground">{check.interestId} · {check.leaseId}</span>
                  </Td>
                  <Td numeric>{check.stated}</Td>
                  <Td numeric>{check.computed}</Td>
                  <Td>
                    <Badge variant={check.direction === 'OVERPAID' ? 'danger' : 'draft'}>{check.direction === 'OVERPAID' ? c.leases.overpaid : c.leases.underpaid}</Badge>
                  </Td>
                  <Td numeric>{money(check.yearly)}</Td>
                </Tr>
              ))}
            </TBody>
          </DataTable>
        ) : (
          <p className="text-muted-foreground">{t.fill(c.leases.allAgree, { checked: view.decimals.checked })}</p>
        )}
        <Conventions label={c.conventions} items={[...view.leases.conventions, ...view.decimals.conventions]} />
      </Section>

      <Section title={t.fill(c.register.title, { plants: view.register.plants, interests: view.register.interests, leases: view.register.leases })}>
        {assets.kind !== 'ok' ? (
          <ApiState result={assets} />
        ) : assets.data.items.length === 0 ? (
          <p className="text-muted-foreground">{c.register.none}</p>
        ) : (
          <>
            <DataTable footer={<Pager label={c.register.pages} base={base} links={pagerLinks({ ...assets.data, itemCount: assets.data.items.length }, assetsAt, keepParams(search), 'assets')} />} label={c.register.caption}>
              <THead>
                <Tr>
                  <Th>{c.register.asset}</Th>
                  <Th>{c.register.detail}</Th>
                  <Th numeric>{c.register.revenue}</Th>
                  <Th>{c.register.checks}</Th>
                </Tr>
              </THead>
              <TBody>
                {assets.data.items.map((asset) => (
                  <Tr key={asset.assetId}>
                    <Td>
                      {asset.name} <span className="text-xs text-muted-foreground">{asset.assetId}</span>
                    </Td>
                    <Td>
                      {asset.plant
                        ? t.fill(c.register.plant, {
                            fuel: asset.plant.fuel,
                            capacity: asset.plant.capacityMw,
                            year: asset.plant.commissionedYear ?? '—',
                            factor: percent(asset.plant.computedCapacityFactor ?? asset.plant.reportedCapacityFactor),
                            ppa: asset.plant.ppaExpiresOn ? t.fill(c.register.plantPpa, { date: asset.plant.ppaExpiresOn }) : c.register.merchant,
                          })
                        : asset.interest
                          ? t.fill(c.register.interest, { type: asset.interest.type, share: asset.interest.share, leaseId: asset.interest.leaseId, boe: grouped(asset.interest.trailingBoe), decline: percent(asset.interest.decline) })
                          : null}
                    </Td>
                    <Td numeric>{money(asset.trailingRevenue)}</Td>
                    <Td>
                      {asset.interest?.decimalOff ? <Badge variant="danger">{t.fill(c.register.decimalOff, { stated: asset.interest.divisionOrderNri ?? '', recomputed: asset.interest.recomputedNri ?? '' })}</Badge> : null}{' '}
                      {asset.interest && asset.interest.heldByProduction === false ? <Badge variant="draft">{t.fill(c.register.notHeld, { until: asset.interest.leaseExpiresOn ? t.fill(c.register.notHeldUntil, { date: asset.interest.leaseExpiresOn }) : '' })}</Badge> : null}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </DataTable>
          </>
        )}
      </Section>

      <Section title={c.read.title}>
        <p className="text-muted-foreground">{c.read.body}</p>
        {view.documents.length === 0 ? <p className="text-muted-foreground">{c.read.none}</p> : null}
        <ul className="flex flex-col gap-2">
          {view.documents.map((document) => (
            <li key={document.id} className="flex flex-wrap items-center gap-2">
              <span className="min-w-64">{document.fileName}</span>
              {document.energy ? <Badge variant="reviewed">{c.read.energyDocument}</Badge> : null}
              {view.canEdit ? (
                <form action={readDocument.bind(null, dealId, document.id)}>
                  <Button type="submit" size="sm" variant="outline">
                    {c.read.button}
                  </Button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t.fill(c.toConfirm.title, { count: view.register.proposedEntries })}>
        {proposed.length === 0 ? <p className="text-muted-foreground">{c.toConfirm.none}</p> : null}
        {proposed.map((item) => (
          <div key={item.id} className="flex flex-col gap-1 border-t border-border pt-2">
            <div>
              <Badge variant="draft">{c.toConfirm.aiProposed}</Badge> <strong>{item.kindLabel}</strong> — {reading(item)}
            </div>
            {itemSource(item)}
            {view.canEdit ? (
              <form action={decideItem.bind(null, dealId, item.id)} className="flex flex-wrap items-center gap-2">
                <input name="asset" defaultValue={item.asset ?? ''} aria-label={c.toConfirm.asset} placeholder={c.toConfirm.assetPlaceholder} className={`${inputClass} w-48`} />
                {ENERGY_ITEM_REGISTRY[item.kind].detail ? <input name="detail" defaultValue={item.detail ?? ''} aria-label={ENERGY_ITEM_REGISTRY[item.kind].detail?.label ?? c.toConfirm.detail} className={`${inputClass} w-32`} /> : null}
                <input name="value" defaultValue={item.value} aria-label={c.toConfirm.figure} className={`${inputClass} w-32`} />
                <input name="note" placeholder={c.toConfirm.notePlaceholder} aria-label={c.toConfirm.note} className={`${inputClass} w-56`} />
                <Button type="submit" size="sm" name="decision" value="CONFIRM">
                  {c.toConfirm.confirm}
                </Button>
                <Button type="submit" size="sm" variant="outline" name="decision" value="REJECT">
                  {c.toConfirm.reject}
                </Button>
              </form>
            ) : null}
          </div>
        ))}
      </Section>

      <Section title={t.fill(c.entries.title, { confirmed: view.register.confirmedEntries, corroborated: view.register.corroboratedEntries })}>
        {entries.kind !== 'ok' ? (
          <ApiState result={entries} />
        ) : entries.data.items.length === 0 ? (
          <p className="text-muted-foreground">{c.entries.none}</p>
        ) : (
          <>
            {entries.data.items.map((item) => (
              <div key={item.id} className="flex flex-col gap-1 border-t border-border pt-2">
                <div>
                  <Badge variant={item.status === 'CONFIRMED' ? 'reviewed' : item.status === 'REJECTED' ? 'danger' : 'draft'}>{c.entries.statuses[item.status]}</Badge> <strong>{item.kindLabel}</strong> — {reading(item)}{' '}
                  <span className="text-xs text-muted-foreground">({c.entries.origins[item.origin]})</span>
                </div>
                {itemSource(item)}
              </div>
            ))}
            <Pager label={c.entries.pages} base={base} links={pagerLinks({ ...entries.data, itemCount: entries.data.items.length }, entriesAt, keepParams(search), 'entries')} />
          </>
        )}
        {view.canEdit ? (
          <details>
            <summary className="cursor-pointer font-medium">{c.entries.byHand}</summary>
            <form action={addItem.bind(null, dealId)} className="mt-2 grid gap-2 sm:grid-cols-4">
              <select name="kind" aria-label={c.entries.kind} className={inputClass}>
                {ENERGY_ITEM_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {ENERGY_ITEM_REGISTRY[kind].label}
                  </option>
                ))}
              </select>
              <select name="documentId" aria-label={c.entries.document} className={inputClass}>
                {view.documents.map((document) => (
                  <option key={document.id} value={document.id}>
                    {document.fileName}
                  </option>
                ))}
              </select>
              <input name="pageNumber" placeholder={c.entries.pageLabel} aria-label={c.entries.pageLabel} inputMode="numeric" className={inputClass} />
              <input name="asset" placeholder={c.entries.assetPlaceholder} aria-label={c.toConfirm.asset} className={inputClass} />
              <input name="detail" placeholder={c.entries.detailPlaceholder} aria-label={c.toConfirm.detail} className={inputClass} />
              <input name="value" placeholder={c.entries.figurePlaceholder} aria-label={c.toConfirm.figure} className={inputClass} />
              <textarea name="quote" placeholder={c.entries.quotePlaceholder} aria-label={c.entries.quote} className={`${inputClass} sm:col-span-4`} rows={2} />
              <div>
                <Button type="submit" size="sm">
                  {c.entries.record}
                </Button>
              </div>
            </form>
          </details>
        ) : null}
      </Section>

      {view.securitization ? <SecuritizationSection view={view.securitization} t={t} money={money} cite={cite} dealId={dealId} /> : null}

      {view.canEdit ? (
        <Section title={c.checks.title}>
          <p className="text-muted-foreground">{c.checks.body}</p>
          <form action={runChecks.bind(null, dealId)}>
            <Button type="submit">{c.checks.run}</Button>
          </form>
        </Section>
      ) : null}
    </div>
  );
}

/**
 * The securitization lens (T-217): each structure's stated terms against the evidence, its concentration, and the
 * exit comparison (the proceeds beside each scenario's latest enterprise value), each figure traced to its source.
 */
function SecuritizationSection({ view, t, money, cite, dealId }: { view: Securitization; t: I18n; money: (value: string | null) => string; cite: (source: Source) => ReactNode; dealId: string }) {
  const c = t.m.energy.securitization;
  return (
    <Section title={c.title}>
      <p className="text-muted-foreground">{c.lensNote}</p>
      {view.structures.length === 0 ? <p className="text-muted-foreground">{c.none}</p> : null}
      {view.structures.map((structure) => (
        <div key={structure.structureId} className="flex flex-col gap-3">
          <h3 className="font-semibold">{t.fill(c.structure, { id: structure.structureId })}</h3>
          <dl className="grid gap-3 sm:grid-cols-4">
            <Figure label={c.notes} value={money(structure.noteAmount)} />
            <Figure label={c.advance} value={structure.advance ? percent(structure.advance.rate) : c.notMeasurable} />
            <Figure label={c.coverage} value={structure.coverage?.dscr ? `${structure.coverage.dscr}×` : c.notMeasurable} />
            <Figure label={c.hedged} value={structure.hedging.hedges ? percent(structure.hedging.cover) : c.noHedges} />
          </dl>
          <p className="flex flex-wrap items-center gap-2">
            <span>{c.pool}:</span>
            {structure.ineligible.length ? <Badge variant="danger">{t.fill(c.ineligible, { categories: structure.ineligible.map((entry) => entry.category).join(', ') })}</Badge> : <Badge variant="reviewed">{c.eligibleOnly}</Badge>}
            {structure.advance ? (
              <Badge variant={structure.advance.above ? 'danger' : 'reviewed'}>{t.fill(structure.advance.above ? c.aboveThreshold : c.withinThreshold, { limit: percent(structure.advance.limit) })}</Badge>
            ) : null}
            {structure.coverage ? <Badge variant={structure.coverage.below ? 'danger' : 'reviewed'}>{t.fill(structure.coverage.below ? c.belowMinimum : c.aboveMinimum, { minimum: structure.coverage.minimum })}</Badge> : null}
            {structure.hedging.hedges ? (
              <Badge variant={structure.hedging.shortCover || structure.hedging.shortTenor ? 'danger' : 'reviewed'}>
                {t.fill(structure.hedging.shortCover || structure.hedging.shortTenor ? c.hedgeShort : c.hedgeMet, { share: percent(structure.hedging.requiredShare), months: structure.hedging.requiredMonths })}
              </Badge>
            ) : (
              <Badge variant="danger">{c.noHedges}</Badge>
            )}
            {structure.advance?.source ? cite(structure.advance.source) : null}
          </p>
          <DataTable label={t.fill(c.concentrationCaption, { id: structure.structureId })}>
            <THead>
              <Tr>
                <Th>{c.dimension}</Th>
                <Th>{c.largest}</Th>
                <Th numeric>{c.share}</Th>
                <Th numeric>{c.limit}</Th>
                <Th>{c.breach}</Th>
              </Tr>
            </THead>
            <TBody>
              {structure.concentration.map((check) => (
                <Tr key={check.dimension}>
                  <Td>{c.dimensions[check.dimension]}</Td>
                  <Td>{check.largest?.name ?? t.fill(c.unrecorded, { count: check.missing })}</Td>
                  <Td numeric>{check.largest ? percent(check.largest.share) : '—'}</Td>
                  <Td numeric>
                    {percent(check.limit)} <span className="text-xs text-muted-foreground">{c.limitSources[check.limitSource]}</span>
                  </Td>
                  <Td>{check.breach ? <Badge variant="danger">{c.breach}</Badge> : check.largest ? c.within : '—'}</Td>
                </Tr>
              ))}
            </TBody>
          </DataTable>
          <DataTable label={t.fill(c.exitCaption, { id: structure.structureId })}>
            <THead>
              <Tr>
                <Th>{c.exitLeg}</Th>
                <Th numeric>{c.exitValue}</Th>
                <Th>{c.exitSource}</Th>
              </Tr>
            </THead>
            <TBody>
              <Tr>
                <Td>{c.absLeg}</Td>
                <Td numeric>{money(structure.exit.absProceeds.net)}</Td>
                <Td>{t.fill(c.structureRow, { id: structure.structureId })}</Td>
              </Tr>
              {structure.exit.outrightSale.map((leg) => (
                <Tr key={leg.runId}>
                  <Td>{t.fill(c.scenarioLeg, { name: leg.scenarioName })}</Td>
                  <Td numeric>{formatAmount(leg.enterpriseValue, leg.currency, { fraction: 'trim' })}</Td>
                  <Td>
                    <Link className="underline" href={`/deals/${dealId}/valuation`}>
                      {t.fill(c.runOf, { date: t.date(leg.ranAt) })}
                    </Link>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </DataTable>
          {structure.exit.outrightSale.length === 0 ? <p className="text-muted-foreground">{c.noScenario}</p> : null}
        </div>
      ))}
      <p className="text-xs text-muted-foreground">{view.comparisonNote}</p>
      <Conventions label={t.m.energy.conventions} items={view.conventions} />
    </Section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">{children}</CardContent>
    </Card>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-foreground/10 p-3">
      <dt className="text-xs font-bold uppercase tracking-wide text-slate-text">{label}</dt>
      <dd className="text-xl font-extrabold tracking-tight" data-numeric>
        {value}
      </dd>
    </div>
  );
}

function Conventions({ items, label }: { items: readonly string[]; label: string }) {
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">{label}</summary>
      <ul className="mt-1 list-disc pl-5">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </details>
  );
}
