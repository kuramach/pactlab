import { Badge, Button, Card, CardContent, CardHeader, CardTitle, type SectionAccent } from '@pactlab/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { getI18n } from '../../../../../lib/i18n/server';
import type { I18n } from '../../../../../lib/i18n';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { percentOf } from '../fintech/format';
import { runChecks } from './actions';
import { formatAmount } from '@pactlab/domain';

interface Source {
  documentId: string;
  documentName: string | null;
  pageNumber: number;
  quote: string;
}
type Renewal = 'GRANTED' | 'NONE' | 'NOT_STATED';
type Assignment = 'FREE' | 'CONSENT' | 'PROHIBITED' | 'NOT_STATED';
interface ClinicsView {
  guardrail: string;
  noInventedFigures: string;
  version: string;
  currency: string;
  canRunChecks: boolean;
  analysisDate: string | null;
  owner: {
    threshold: string;
    providerRef: string | null;
    source: Source | null;
    share: { source: 'SERVICE_LINES' | 'CLINICIAN_COLLECTIONS'; from: string; to: string; collected: string | null; collectionShare: string | null; visits: string | null; visitShare: string | null } | null;
    succession: { inPlace: boolean; source: Source | null } | null;
  };
  serviceLines: {
    from: string;
    to: string;
    missing: string[];
    collected: string | null;
    count: number;
    lines: { serviceLine: string; collected: string | null; share: string | null; directCost: string | null; margin: string | null; visits: string; ownerOnly: boolean; providers: { providerRef: string; share: string | null }[] }[];
  } | null;
  referrals: { threshold: string; from: string; to: string; missing: string[]; visits: string; count: number; sources: { source: string; sourceType: string; visits: string; share: string | null; selfReferral: boolean }[] } | null;
  premises: {
    shortTermMonths: number;
    terms: Record<'EXPIRY' | 'RENEWAL' | 'ASSIGNMENT', string>;
    measuredFrom: { date: string; basis: 'EXPECTED_CLOSING' | 'ANALYSIS_DATE'; source: Source | null } | null;
    leases: { documentId: string; documentName: string | null; heading: Source | null; expiresOn: string | null; expiry: Source | null; monthsRemaining: number | null; short: boolean; renewal: Renewal; renewalSource: Source | null; assignment: Assignment; assignmentSource: Source | null }[];
  };
}

const grouped = (value: string | null) => {
  if (value === null) return '—';
  const negative = value.startsWith('-');
  const [whole = ''] = value.replace('-', '').split('.');
  return `${negative ? '−' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
};
const outcomeMessage = (t: I18n, outcome: string | undefined): Record<string, string> => {
  const checks = outcome?.match(/^ok-checks-(\d+)$/);
  return checks ? { [checks[0]]: t.plural(Number(checks[1]), t.m.clinics.checksRan) } : {};
};

/**
 * Small clinics (T-161): what concentrates in a clinic of a few sites — the selling owner's share of
 * visits and collections by service line, the lines only the owner delivers, succession on file or
 * not, visits by referral source, and the clinic lease (term after closing, renewal, assignment). The
 * healthcare evidence (collections, credentials, payer contracts, the P&L by year) is on the Practice
 * tab, reused as it is. Read-only; the checks run into Findings. Documents, dates and arithmetic only.
 */
export default async function ClinicsPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.clinics;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = typeof search['outcome'] === 'string' ? search['outcome'] : undefined;
  const result = await apiGet<ClinicsView>(`/v1/deals/${dealId}/clinics`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const money = (value: string | null) => (value === null ? '—' : formatAmount(value, view.currency, { fraction: 'trim' }));
  const cite = (source: Source) => (
    <Link className="underline" href={`/deals/${dealId}/documents?documentId=${source.documentId}&page=${source.pageNumber}`}>
      {source.documentName ?? c.document} {t.fill(c.page, { page: source.pageNumber })}
    </Link>
  );
  const { owner, serviceLines, referrals, premises } = view;

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={outcomeMessage(t, outcome)} t={t} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{c.guardrailLead}</strong> {view.guardrail} {view.noInventedFigures} {c.visibility} {c.collectionsOn.split('{link}')[0]}
        <Link className="underline" href={`/deals/${dealId}/healthcare`}>
          {c.practice}
        </Link>
        {c.collectionsOn.split('{link}')[1]}
      </p>

      <Section title={c.owner.title} accent="plum">
        {!owner.providerRef ? (
          <p className="text-muted-foreground">{c.owner.notNamed}</p>
        ) : (
          <>
            <p>
              <strong>{owner.providerRef}</strong>
              {c.owner.namedStart}
              {owner.source ? <> ({cite(owner.source)})</> : null}
              {c.owner.namedEnd}
            </p>
            {owner.share ? (
              <dl className="grid gap-3 sm:grid-cols-3">
                <Figure label={t.fill(c.owner.shareOfCollections, { from: owner.share.from, to: owner.share.to })} value={percentOf(owner.share.collectionShare, 1)} />
                <Figure label={c.owner.shareOfVisits} value={percentOf(owner.share.visitShare, 1)} />
                <Figure label={c.owner.collected} value={money(owner.share.collected)} />
              </dl>
            ) : (
              <p className="text-muted-foreground">{c.owner.noExport}</p>
            )}
            <p>
              {owner.succession ? (
                <>
                  {owner.succession.inPlace ? <Badge variant="evidence">{c.owner.coverDescribed}</Badge> : <Badge variant="danger">{c.owner.noCover}</Badge>} “{owner.succession.source?.quote}” {owner.succession.source ? cite(owner.succession.source) : null}
                </>
              ) : (
                <>
                  <Badge variant="danger">{c.owner.notInEvidence}</Badge> {c.owner.noSuccession}
                </>
              )}
            </p>
            <p className="text-xs text-muted-foreground">
              {t.fill(c.owner.explainer, { share: percentOf(owner.threshold, 0), export: owner.share?.source === 'CLINICIAN_COLLECTIONS' ? c.owner.exportClinician : c.owner.exportServiceLine })}
            </p>
          </>
        )}
      </Section>

      <Section title={c.lines.title} accent="indigo">
        {!serviceLines ? (
          <p className="text-muted-foreground">{c.lines.none}</p>
        ) : (
          <>
            <table className="w-full text-left">
              <caption className="sr-only">{c.lines.caption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.lines.serviceLine}</th>
                  <th scope="col" className="text-right">{c.lines.collected}</th>
                  <th scope="col" className="text-right">{c.lines.share}</th>
                  <th scope="col" className="text-right">{c.lines.margin}</th>
                  <th scope="col">{c.lines.providers}</th>
                </tr>
              </thead>
              <tbody>
                {serviceLines.lines.map((line) => (
                  <tr key={line.serviceLine} className="border-t border-border">
                    <td>
                      {line.serviceLine} {line.ownerOnly ? <Badge variant="danger">{c.lines.ownerOnly}</Badge> : null}
                    </td>
                    <td className="text-right" data-numeric>{money(line.collected)}</td>
                    <td className="text-right" data-numeric>{percentOf(line.share, 1)}</td>
                    <td className="text-right" data-numeric>{percentOf(line.margin, 1)}</td>
                    <td>{line.providers.map((provider) => `${provider.providerRef} ${percentOf(provider.share, 0)}`).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-muted-foreground">
              {t.plural(serviceLines.count, c.lines.summary, { from: serviceLines.from, to: serviceLines.to, collected: money(serviceLines.collected) })}
              {serviceLines.missing.length ? t.fill(c.lines.missingMonths, { months: serviceLines.missing.join(', ') }) : ''}
              {c.lines.drafted}
            </p>
          </>
        )}
      </Section>

      <Section title={c.referrals.title} accent="teal">
        {!referrals ? (
          <p className="text-muted-foreground">{c.referrals.none}</p>
        ) : (
          <>
            <table className="w-full text-left">
              <caption className="sr-only">{c.referrals.caption}</caption>
              <thead>
                <tr className="text-xs text-muted-foreground">
                  <th scope="col">{c.referrals.source}</th>
                  <th scope="col">{c.referrals.type}</th>
                  <th scope="col" className="text-right">{c.referrals.visits}</th>
                  <th scope="col" className="text-right">{c.referrals.shareOfVisits}</th>
                </tr>
              </thead>
              <tbody>
                {referrals.sources.map((entry) => (
                  <tr key={entry.source} className="border-t border-border">
                    <td>
                      {entry.source} {!entry.selfReferral && entry.share !== null && Number(entry.share) >= Number(referrals.threshold) ? <Badge variant="danger">{c.referrals.dominant}</Badge> : null}
                    </td>
                    <td>{entry.sourceType || '—'}</td>
                    <td className="text-right" data-numeric>{grouped(entry.visits)}</td>
                    <td className="text-right" data-numeric>{percentOf(entry.share, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-muted-foreground">
              {t.plural(referrals.count, c.referrals.summary, { from: referrals.from, to: referrals.to, visits: grouped(referrals.visits), shown: referrals.count > referrals.sources.length ? t.fill(c.referrals.shown, { count: referrals.sources.length }) : '' })}
              {referrals.missing.length ? t.fill(c.referrals.missingMonths, { months: referrals.missing.join(', ') }) : ''}
              {t.fill(c.referrals.drafted, { share: percentOf(referrals.threshold, 0) })}
            </p>
          </>
        )}
      </Section>

      <Section title={c.premises.title} accent="bronze">
        {premises.leases.length === 0 ? (
          <p className="text-muted-foreground">{c.premises.none}</p>
        ) : (
          <>
            {premises.leases.map((lease) => (
              <div key={lease.documentId} className="flex flex-col gap-2">
                <p>
                  <strong>{lease.documentName ?? c.premises.lease}</strong> {lease.heading ? cite(lease.heading) : null}
                </p>
                <dl className="grid gap-3 sm:grid-cols-3">
                  <Figure label={premises.terms.EXPIRY} value={lease.expiresOn ?? c.premises.notStated} />
                  <Figure label={c.premises.monthsLeft} value={lease.monthsRemaining === null ? '—' : String(lease.monthsRemaining)} />
                  <Figure label={premises.terms.RENEWAL} value={c.renewals[lease.renewal]} />
                </dl>
                <ul className="flex flex-col gap-1">
                  {lease.expiry ? <li>“{lease.expiry.quote}” {cite(lease.expiry)}</li> : null}
                  {lease.renewalSource ? <li>“{lease.renewalSource.quote}” {cite(lease.renewalSource)}</li> : null}
                  <li>
                    {premises.terms.ASSIGNMENT}: {lease.assignment === 'CONSENT' || lease.assignment === 'PROHIBITED' ? <Badge variant="draft">{c.assignments[lease.assignment]}</Badge> : c.assignments[lease.assignment]}
                    {lease.assignmentSource ? <> — “{lease.assignmentSource.quote}” {cite(lease.assignmentSource)}</> : null}
                  </li>
                </ul>
                {lease.short && lease.renewal !== 'GRANTED' ? <p><Badge variant="danger">{c.premises.shortTerm}</Badge> {t.fill(c.premises.shortLine, { months: premises.shortTermMonths })}</p> : null}
              </div>
            ))}
            <p className="text-xs text-muted-foreground">
              {premises.measuredFrom
                ? premises.measuredFrom.basis === 'EXPECTED_CLOSING'
                  ? <>{t.fill(c.premises.measuredClosing, { date: premises.measuredFrom.date })}{premises.measuredFrom.source ? <> ({cite(premises.measuredFrom.source)})</> : null}.</>
                  : t.fill(c.premises.measuredAnalysis, { date: premises.measuredFrom.date })
                : c.premises.measuredNone}{' '}
              {c.premises.notLegal}
            </p>
          </>
        )}
      </Section>

      {view.canRunChecks ? (
        <Section title={c.checks.title} accent="slate">
          <p className="text-muted-foreground">
            {c.checks.description}
          </p>
          <form action={runChecks.bind(null, dealId)}>
            <Button type="submit">{c.checks.run}</Button>
          </form>
        </Section>
      ) : null}
    </div>
  );
}

function Section({ title, accent, children }: { title: string; accent: SectionAccent; children: ReactNode }) {
  return (
    <Card accent={accent}>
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
