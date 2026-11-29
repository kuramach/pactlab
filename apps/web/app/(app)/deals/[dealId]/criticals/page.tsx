import { CRITICAL_RATING_LABELS, type CriticalRating, type CriticalStructure } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { StructureFields, type CriticalMetricOption } from '../../../_lib/criticals/fields';
import { getI18n } from '../../../../../lib/i18n/server';
import type { I18n } from '../../../../../lib/i18n';
import { apiGet } from '../../_lib/api';
import { AskSellerButton } from '../../_lib/ask-seller';
import { OutcomeBanner } from '../../_lib/outcome';
import { Slots } from '../../_lib/slots';
import { ApiState } from '../../_lib/states';
import { addPactCritical, clearOverride, confirmPactCritical, evaluateCriticals, overrideStandard, promoteCritical } from './actions';

interface Figure {
  period: string | null;
  display: string | null;
  outcome: 'MET' | 'BORDERLINE' | 'MISSED' | 'MISSING';
  source: 'CALCULATED' | 'DOCUMENT';
  citation: { documentId: string; documentName: string | null; pageNumber: number; quote: string } | null;
}
interface Row {
  key: string;
  origin: 'ORG' | 'PACT';
  words: string | null;
  version: number;
  state: 'PROPOSED' | 'CONFIRMED' | 'DISABLED' | 'RETIRED';
  structure: CriticalStructure | null;
  structureText: string | null;
  standard: { version: number; structureText: string | null } | null;
  override: { key: string; version: number; disabled: boolean; structureText: string | null; reason: string; at: string } | null;
  metric: { label: string; settles: string; requests: string } | null;
  evaluation: {
    rating: CriticalRating;
    rationale: string;
    missing: string | null;
    requests: string | null;
    policyBreach: boolean;
    findingId: string | null;
    figures: Figure[];
    formula: string | null;
    evidenceIds: string[];
    ratedVersion: number;
    ratedStructureText: string | null;
    olderVersion: boolean;
    stale: boolean;
    evaluatedAt: string;
  } | null;
}
interface Panel {
  rows: Row[];
  summary: { good: number; even: number; bad: number; noEvidence: number; policyBreaches: number; stale: boolean };
  vocabulary: CriticalMetricOption[];
  canEdit: boolean;
  canOverride: boolean;
  canPromote: boolean;
  engineVersion: string;
}

const TONE = { GOOD: 'reviewed', EVEN: 'draft', BAD: 'danger', NO_EVIDENCE: 'evidence' } as const;
const inputClass = 'rounded-md border border-border bg-background px-2 py-1 text-sm';

/**
 * Deal Criticals (T-179): the organization's red lines on this pact. One row per critical, grouped by origin, with
 * the words, the confirmed threshold, the rating and its receipts. Buyer-confidential: the seller never sees this page.
 */
export default async function CriticalsPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.criticals;
  const { dealId } = await params;
  const outcome = (await searchParams)['outcome'];
  const result = await apiGet<Panel>(`/v1/deals/${dealId}/criticals`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const panel = result.data;
  const org = panel.rows.filter((row) => row.origin === 'ORG');
  const pact = panel.rows.filter((row) => row.origin === 'PACT');

  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} />
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-muted-foreground">
          <Slots
            text={t.fill(c.summary, { good: panel.summary.good, even: panel.summary.even, bad: panel.summary.bad, noEvidence: panel.summary.noEvidence, version: panel.engineVersion, breaches: '{breaches}' })}
            slots={{
              breaches:
                panel.summary.policyBreaches > 0 ? (
                  <>
                    {' · '}
                    <strong className="text-red-800">{t.plural(panel.summary.policyBreaches, c.breaches)}</strong>
                  </>
                ) : null,
            }}
          />
        </p>
        {panel.canEdit ? (
          <form action={evaluateCriticals.bind(null, dealId)}>
            <Button type="submit" size="sm" variant={panel.summary.stale ? 'default' : 'outline'}>
              {panel.summary.stale ? c.rateAgain : c.rate}
            </Button>
          </form>
        ) : null}
      </div>

      <Group title={c.org.title} description={c.org.description}>
        {org.length === 0 ? (
          <p className="text-muted-foreground">
            <Slots text={c.org.empty} slots={{ link: <Link className="underline" href="/settings/criticals">{c.org.link}</Link> }} />
          </p>
        ) : null}
        {org.map((row) => (
          <CriticalRow key={row.key} dealId={dealId} row={row} panel={panel} t={t} />
        ))}
      </Group>

      <Group title={c.pact.title} description={c.pact.description}>
        {pact.map((row) => (
          <CriticalRow key={row.key} dealId={dealId} row={row} panel={panel} t={t} />
        ))}
        {panel.canEdit ? (
          <form action={addPactCritical.bind(null, dealId)} className="flex flex-wrap items-end gap-2">
            <label className="flex grow flex-col gap-1">
              <span className="text-xs text-muted-foreground">{c.pact.wordsLabel}</span>
              <input name="words" required minLength={3} maxLength={500} placeholder={c.pact.wordsPlaceholder} className={inputClass} />
            </label>
            <Button type="submit" size="sm" variant="outline">
              {c.pact.propose}
            </Button>
          </form>
        ) : null}
      </Group>
    </div>
  );
}

function CriticalRow({ dealId, row, panel, t }: { dealId: string; row: Row; panel: Panel; t: I18n }) {
  const c = t.m.criticals.row;
  const evaluation = row.evaluation;
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{row.words ?? row.structureText}</span>
        {evaluation ? <Badge variant={TONE[evaluation.rating]}>{CRITICAL_RATING_LABELS[evaluation.rating]}</Badge> : null}
        {evaluation?.policyBreach ? <Badge variant="danger">{c.policyBreach}</Badge> : null}
        {row.state === 'PROPOSED' ? <Badge variant="draft">{c.notConfirmed}</Badge> : null}
        {row.state === 'DISABLED' ? <Badge variant="draft">{c.switchedOff}</Badge> : null}
        {evaluation?.stale ? <Badge variant="draft">{c.stale}</Badge> : null}
        {evaluation?.olderVersion ? <Badge variant="draft">{t.fill(c.olderVersion, { version: evaluation.ratedVersion })}</Badge> : null}
      </div>
      <p className="text-muted-foreground">
        {row.override ? (
          <Slots
            text={t.fill(c.overrideLine, { standard: row.standard?.structureText ?? '', pact: '{pact}', reason: row.override.reason })}
            slots={{ pact: <strong>{row.override.disabled ? c.switchedOffShort : row.override.structureText}</strong> }}
          />
        ) : row.structureText ? (
          <Slots text={c.confirmedThreshold} slots={{ threshold: <strong>{row.structureText}</strong> }} />
        ) : (
          c.noStructure
        )}
      </p>
      {evaluation ? (
        <div className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2">
          <p>{evaluation.rationale}</p>
          {evaluation.figures.length > 0 ? (
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {evaluation.figures.map((figure, index) => (
                <li key={index} className="tabular-nums">
                  <Slots
                    text={t.fill(c.figureLine, { period: figure.period ?? (figure.source === 'DOCUMENT' ? c.stated : c.figure), value: '{value}', outcome: '{outcome}' })}
                    slots={{ value: <strong>{figure.display ?? '—'}</strong>, outcome: <span className="text-muted-foreground">({t.m.criticals.outcomeLabel[figure.outcome]})</span> }}
                  />
                  {figure.citation ? (
                    <>
                      {' '}
                      <Link className="underline" href={`/deals/${dealId}/documents?documentId=${figure.citation.documentId}&page=${figure.citation.pageNumber}`}>
                        {t.fill(c.page, { name: figure.citation.documentName ?? c.document, page: figure.citation.pageNumber })}
                      </Link>
                      : “{figure.citation.quote}”
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {evaluation.formula ? (
            <p className="text-xs text-muted-foreground">
              <Badge variant="calculation">{c.calculated}</Badge> {evaluation.formula}
            </p>
          ) : null}
          <p className="flex flex-wrap gap-3 text-xs">
            {evaluation.evidenceIds.slice(0, 3).map((id, index) => (
              <Link key={id} className="underline" href={`/deals/${dealId}/evidence/${id}`}>
                {t.fill(c.sourceRow, { number: index + 1 })}
              </Link>
            ))}
            {evaluation.evidenceIds.length > 3 ? <span className="text-muted-foreground">{t.fill(c.moreRows, { count: evaluation.evidenceIds.length - 3 })}</span> : null}
            {evaluation.findingId ? (
              <Link className="underline" href={`/deals/${dealId}/findings/${evaluation.findingId}`}>
                {c.finding}
              </Link>
            ) : null}
          </p>
          {evaluation.missing ? (
            <div className="flex flex-wrap items-center gap-2">
              <span>
                <strong>{c.settle}</strong> {evaluation.missing}
              </span>
              {evaluation.requests && panel.canEdit ? <AskSellerButton dealId={dealId} items={[evaluation.requests]} note={t.fill(c.note, { missing: evaluation.missing })} label={c.askSeller} copy={t.m.dealsHub.askSeller} /> : null}
            </div>
          ) : null}
        </div>
      ) : row.state === 'CONFIRMED' ? (
        <p className="text-xs text-muted-foreground">{c.notRated}</p>
      ) : null}
      {row.origin === 'PACT' && row.state === 'PROPOSED' && panel.canEdit ? (
        <form action={confirmPactCritical.bind(null, dealId, row.key, row.version)} className="flex flex-col gap-2">
          <StructureFields metrics={panel.vocabulary} value={row.structure} />
          <Button type="submit" size="sm" className="w-fit">
            {c.confirm}
          </Button>
        </form>
      ) : null}
      {row.origin === 'PACT' && row.state === 'CONFIRMED' && panel.canPromote ? (
        <form action={promoteCritical.bind(null, dealId, row.key)}>
          <Button type="submit" size="sm" variant="ghost">
            {c.promote}
          </Button>
        </form>
      ) : null}
      {row.origin === 'ORG' && panel.canOverride ? (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">{c.override}</summary>
          <form action={overrideStandard.bind(null, dealId, row.key)} className="mt-2 flex flex-col gap-2">
            <StructureFields metrics={panel.vocabulary} value={row.structure ?? null} lockMetric />
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex items-center gap-1 text-xs">
                <input type="checkbox" name="mode" value="off" /> {c.switchOff}
              </label>
              <input name="reason" required minLength={3} maxLength={500} placeholder={c.reasonPlaceholder} aria-label={c.reasonAria} className={`${inputClass} w-80`} />
              <Button type="submit" size="sm" variant="outline">
                {c.record}
              </Button>
            </div>
          </form>
          {row.override ? (
            <form action={clearOverride.bind(null, dealId, row.override.key, row.override.version)} className="mt-2">
              <Button type="submit" size="sm" variant="ghost">
                {c.back}
              </Button>
            </form>
          ) : null}
        </details>
      ) : null}
    </div>
  );
}

function Group({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">{children}</CardContent>
    </Card>
  );
}
