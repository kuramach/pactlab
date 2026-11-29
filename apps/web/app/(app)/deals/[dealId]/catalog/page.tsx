import type { Page } from '@pactlab/contracts';
import { MUSIC_ITEM_KINDS, MUSIC_ITEM_REGISTRY, type MusicItemKind, formatAmount } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@pactlab/ui';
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

interface CatalogView {
  guardrail: string;
  noInventedIncome: string;
  version: string;
  currency: string;
  canEdit: boolean;
  register: { works: number; splits: number; grants: number; statementLines: number; confirmedEntries: number; corroboratedEntries: number; proposedEntries: number; withoutTitleEvidence: number };
  income: {
    latestPeriodEnd: string | null;
    periods: string[];
    trailing: string;
    prior: string;
    change: string | null;
    decayAdjusted: string;
    bySource: { source: string; label: string; amount: string }[];
    bands: { key: string; label: string; works: number; trailing: string; prior: string; change: string | null; decayAdjusted: string }[];
    conventions: string[];
    gaps: { payer: string; missing: string[] }[];
  };
  termination: {
    analysisDate: string | null;
    holdYears: number;
    holdSource: 'CHOSEN' | 'STATED' | 'DEFAULT';
    holdEnds: string | null;
    exposedIncome: string;
    share: string | null;
    material: boolean;
    threshold: string;
    grants: { workId: string; title: string; statute: string; opens: string; closes: string; share: string | null; exposedIncome: string }[];
    grantCount: number;
    undated: string[];
    conventions: string[];
  };
  documents: { id: string; fileName: string; category: string | null; rights: boolean }[];
}
interface WorkRow {
  workId: string;
  title: string;
  type: string;
  pro: string | null;
  releaseYear: number | null;
  usWork: boolean;
  trailing: string;
  share: string | null;
  title_evidence: { registration: boolean; assignment: boolean };
  splitSheetTotal: string | null;
  termination: { statute: string; opens: string; closes: string; insideHold: boolean } | null;
}
interface Item {
  id: string;
  kind: MusicItemKind;
  kindLabel: string;
  work: string | null;
  detail: string | null;
  value: string | null;
  date: string | null;
  status: 'PROPOSED' | 'CONFIRMED' | 'REJECTED';
  origin: 'AI' | 'PERSON';
  citation: { documentId: string; documentName: string | null; pageNumber: number; quote: string; valid: boolean };
}

const outcomeMessage = (outcome: string | undefined, t: I18n): Record<string, string> => {
  const c = t.m.catalog;
  const read = outcome?.match(/^ok-read-(\d+)-(\d+)$/);
  if (read) return { [read[0]]: t.plural(Number(read[1]), c.readDone, { dropped: read[2] !== '0' ? t.fill(c.dropped, { count: read[2] ?? '0' }) : '' }) };
  const checks = outcome?.match(/^ok-checks-(\d+)$/);
  if (checks) return { [checks[0]]: t.plural(Number(checks[1]), c.checksRan) };
  return c.outcomes;
};
const percent = (fraction: string | null) => formatRatio(fraction);
const inputClass = 'rounded-md border border-border bg-background px-2 py-1 text-sm';

/**
 * Music rights (T-140): the works and rights register, the royalty income model with decay by
 * catalog age, and the termination exposure inside the hold — all from imported register data,
 * statements and the entries a person confirmed from rights documents. Diligence support only;
 * the buyer's own side (the seller never sees this page).
 */
export default async function CatalogPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.catalog;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = typeof search['outcome'] === 'string' ? search['outcome'] : undefined;
  const holdRaw = typeof search['hold'] === 'string' ? search['hold'] : '';
  const hold = /^\d{1,2}$/.test(holdRaw) && Number(holdRaw) >= 1 && Number(holdRaw) <= 30 ? holdRaw : '';
  const holdQuery = hold ? `holdYears=${hold}` : '';
  const worksAt = readPage(search, 'works');
  const entriesAt = readPage(search, 'entries');
  const [result, works, entries, proposedResult] = await Promise.all([
    apiGet<CatalogView>(`/v1/deals/${dealId}/catalog${holdQuery ? `?${holdQuery}` : ''}`),
    apiGet<Page<WorkRow>>(`/v1/deals/${dealId}/catalog/works?${[holdQuery, pageApiQuery(worksAt, 25)].filter(Boolean).join('&')}`),
    apiGet<Page<Item>>(`/v1/deals/${dealId}/catalog/items?${[pageApiQuery(entriesAt, 25)].filter(Boolean).join('&')}`),
    apiGet<Page<Item>>(`/v1/deals/${dealId}/catalog/items?status=PROPOSED&limit=50`),
  ]);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const money = (value: string | null) => (value === null ? '—' : formatAmount(value, view.currency, { fraction: 'trim' }));
  const base = `/deals/${dealId}/catalog`;
  const proposed = proposedResult.kind === 'ok' ? proposedResult.data.items : [];
  const source = (item: Item) => (
    <span className="text-muted-foreground">
      <Link className="underline" href={`/deals/${dealId}/documents?documentId=${item.citation.documentId}&page=${item.citation.pageNumber}`}>
        {item.citation.documentName ?? c.document} {t.fill(c.page, { page: item.citation.pageNumber })}
      </Link>
      : “{item.citation.quote}” {item.citation.valid ? null : <Badge variant="danger">{c.quoteGone}</Badge>}
    </span>
  );
  const reading = (item: Item) => [item.work, item.detail, item.value !== null ? (MUSIC_ITEM_REGISTRY[item.kind].value === 'PERCENT' ? t.fill(c.percent, { value: item.value }) : money(item.value)) : null, item.date].filter(Boolean).join(' · ');

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={outcomeMessage(outcome, t)} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.guardrailLead}</strong> {view.guardrail} {view.noInventedIncome} {c.visibility}
      </p>

      <Section title={c.income.title}>
        {view.income.latestPeriodEnd === null ? (
          <p className="text-muted-foreground">{c.income.none}</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-4">
              <Figure label={t.fill(c.income.trailing, { date: view.income.latestPeriodEnd })} value={money(view.income.trailing)} />
              <Figure label={c.income.prior} value={money(view.income.prior)} />
              <Figure label={c.income.change} value={percent(view.income.change)} />
              <Figure label={c.income.decayAdjusted} value={money(view.income.decayAdjusted)} />
            </dl>
            <table className="w-full text-left">
              <caption className="sr-only">{c.income.bySourceCaption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.income.source}</th>
                  <th scope="col" className="text-right">{c.income.trailingIncome}</th>
                </tr>
              </thead>
              <tbody>
                {view.income.bySource.map((row) => (
                  <tr key={row.source} className="border-t border-border">
                    <td>{row.label}</td>
                    <td className="text-right" data-numeric>{money(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className="w-full text-left">
              <caption className="text-left text-xs font-bold uppercase tracking-wide text-muted-foreground">{c.income.decayCaption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.income.ageBand}</th>
                  <th scope="col" className="text-right">{c.income.works}</th>
                  <th scope="col" className="text-right">{c.income.priorColumn}</th>
                  <th scope="col" className="text-right">{c.income.trailingColumn}</th>
                  <th scope="col" className="text-right">{c.income.changeColumn}</th>
                  <th scope="col" className="text-right">{c.income.decayColumn}</th>
                </tr>
              </thead>
              <tbody>
                {view.income.bands.map((band) => (
                  <tr key={band.key} className="border-t border-border">
                    <td>{band.label}</td>
                    <td className="text-right" data-numeric>{band.works}</td>
                    <td className="text-right" data-numeric>{money(band.prior)}</td>
                    <td className="text-right" data-numeric>{money(band.trailing)}</td>
                    <td className="text-right" data-numeric>{band.change === null ? c.income.noPrior : percent(band.change)}</td>
                    <td className="text-right" data-numeric>{money(band.decayAdjusted)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {view.income.gaps.length ? (
              <p>
                <Badge variant="danger">{c.income.missing}</Badge>{' '}
                {t.fill(c.income.gaps, { gaps: view.income.gaps.map((gap) => `${gap.payer}: ${gap.missing.join(', ')}`).join('; ') })}
              </p>
            ) : (
              <p className="text-muted-foreground">{t.fill(c.income.periods, { periods: view.income.periods.join(', ') })}</p>
            )}
            <Conventions label={c.conventions} items={view.income.conventions} />
          </>
        )}
      </Section>

      <Section title={c.termination.title}>
        <form className="flex flex-wrap items-end gap-2" action={base}>
          <label className="flex flex-col gap-1 text-xs font-medium">
            {c.termination.hold}
            <input name="hold" defaultValue={hold || String(view.termination.holdYears)} inputMode="numeric" className={`${inputClass} w-24`} />
          </label>
          <Button type="submit" size="sm" variant="outline">
            {c.termination.recompute}
          </Button>
          <span className="text-xs text-muted-foreground">{t.fill(c.termination.using, { source: c.termination.holdSources[view.termination.holdSource], years: view.termination.holdYears, end: view.termination.holdEnds ?? '—' })}</span>
        </form>
        <p>
          <Slots
            text={c.termination.exposure}
            slots={{
              badge: view.termination.material ? <Badge variant="danger">{c.termination.material}</Badge> : <Badge variant="reviewed">{t.fill(c.termination.below, { threshold: percent(view.termination.threshold) })}</Badge>,
              share: <strong>{percent(view.termination.share)}</strong>,
              income: money(view.termination.exposedIncome),
            }}
          />
        </p>
        {view.termination.grants.length ? (
          <table className="w-full text-left">
            <caption className="sr-only">{c.termination.caption}</caption>
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col">{c.termination.work}</th>
                <th scope="col">{c.termination.statute}</th>
                <th scope="col">{c.termination.window}</th>
                <th scope="col" className="text-right">{c.termination.shareOfWork}</th>
                <th scope="col" className="text-right">{c.termination.exposed}</th>
              </tr>
            </thead>
            <tbody>
              {view.termination.grants.map((grant) => (
                <tr key={`${grant.workId}:${grant.opens}`} className="border-t border-border">
                  <td>
                    {grant.title} <span className="text-xs text-muted-foreground">{grant.workId}</span>
                  </td>
                  <td>{grant.statute}</td>
                  <td>
                    {grant.opens} – {grant.closes}
                  </td>
                  <td className="text-right" data-numeric>{percent(grant.share)}</td>
                  <td className="text-right" data-numeric>{money(grant.exposedIncome)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {view.termination.grantCount > view.termination.grants.length ? <p className="text-xs text-muted-foreground">{t.fill(c.termination.largest, { shown: view.termination.grants.length, count: view.termination.grantCount })}</p> : null}
        {view.termination.undated.length ? <p className="text-xs">{t.fill(c.termination.undated, { list: view.termination.undated.join(', ') })}</p> : null}
        <Conventions label={c.conventions} items={view.termination.conventions} />
      </Section>

      <Section title={t.fill(c.works.title, { works: view.register.works, grants: view.register.grants, lines: view.register.statementLines })}>
        {view.register.withoutTitleEvidence ? (
          <p>
            <Badge variant="danger">{c.works.titleGaps}</Badge> {t.plural(view.register.withoutTitleEvidence, c.works.gapsLine)}
          </p>
        ) : null}
        {works.kind !== 'ok' ? (
          <ApiState result={works} />
        ) : works.data.items.length === 0 ? (
          <p className="text-muted-foreground">{c.works.none}</p>
        ) : (
          <>
            <table className="w-full text-left">
              <caption className="sr-only">{c.works.caption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.works.work}</th>
                  <th scope="col">{c.works.released}</th>
                  <th scope="col" className="text-right">{c.works.trailing}</th>
                  <th scope="col" className="text-right">{c.works.share}</th>
                  <th scope="col">{c.works.titleEvidence}</th>
                  <th scope="col" className="text-right">{c.works.splitSheet}</th>
                  <th scope="col">{c.works.window}</th>
                </tr>
              </thead>
              <tbody>
                {works.data.items.map((work) => (
                  <tr key={work.workId} className="border-t border-border align-top">
                    <td>
                      {work.title} <span className="text-xs text-muted-foreground">{work.workId} · {work.type}{work.pro ? ` · ${work.pro}` : ''}</span>
                    </td>
                    <td>{work.releaseYear ?? '—'}</td>
                    <td className="text-right" data-numeric>{money(work.trailing)}</td>
                    <td className="text-right" data-numeric>{percent(work.share)}</td>
                    <td>
                      {work.title_evidence.registration && work.title_evidence.assignment ? (
                        c.works.registeredAssigned
                      ) : (
                        <Badge variant="danger">{[work.title_evidence.registration ? null : c.works.noRegistration, work.title_evidence.assignment ? null : c.works.noAssignment].filter(Boolean).join(', ')}</Badge>
                      )}
                    </td>
                    <td className="text-right" data-numeric>
                      {work.splitSheetTotal === null ? '—' : work.splitSheetTotal === '100' ? '100%' : <Badge variant="danger">{work.splitSheetTotal}%</Badge>}
                    </td>
                    <td>{work.termination ? t.fill(c.works.termination, { statute: work.termination.statute, opens: work.termination.opens, closes: work.termination.closes, inside: work.termination.insideHold ? c.works.insideHold : '' }) : work.usWork ? c.works.none2 : c.works.notUs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager label={c.works.pages} base={base} links={pagerLinks({ ...works.data, itemCount: works.data.items.length }, worksAt, keepParams(search), 'works')} />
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
              {document.rights ? <Badge variant="reviewed">{c.read.rightsDocument}</Badge> : null}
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
            {source(item)}
            {view.canEdit ? (
              <form action={decideItem.bind(null, dealId, item.id)} className="flex flex-wrap items-center gap-2">
                {MUSIC_ITEM_REGISTRY[item.kind].work ? <input name="work" defaultValue={item.work ?? ''} aria-label={c.toConfirm.work} className={`${inputClass} w-32`} /> : null}
                {MUSIC_ITEM_REGISTRY[item.kind].detail ? <input name="detail" defaultValue={item.detail ?? ''} aria-label={MUSIC_ITEM_REGISTRY[item.kind].detail ?? c.toConfirm.detail} className={`${inputClass} w-40`} /> : null}
                {MUSIC_ITEM_REGISTRY[item.kind].value !== 'NONE' ? <input name="value" defaultValue={item.value ?? ''} aria-label={c.toConfirm.figure} className={`${inputClass} w-28`} /> : null}
                {MUSIC_ITEM_REGISTRY[item.kind].date ? <input name="date" defaultValue={item.date ?? ''} aria-label={MUSIC_ITEM_REGISTRY[item.kind].date ?? c.toConfirm.date} placeholder={c.toConfirm.datePlaceholder} className={`${inputClass} w-32`} /> : null}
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
                {source(item)}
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
                {MUSIC_ITEM_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {MUSIC_ITEM_REGISTRY[kind].label}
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
              <input name="work" placeholder={c.entries.workPlaceholder} aria-label={c.toConfirm.work} className={inputClass} />
              <input name="detail" placeholder={c.entries.detailPlaceholder} aria-label={c.toConfirm.detail} className={inputClass} />
              <input name="value" placeholder={c.entries.figurePlaceholder} aria-label={c.toConfirm.figure} className={inputClass} />
              <input name="date" placeholder={c.entries.datePlaceholder} aria-label={c.toConfirm.date} className={inputClass} />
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">{children}</CardContent>
    </Card>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-navy/10 p-3">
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
