import { lineageTrail } from '@pactlab/domain';
import { Badge, Breadcrumbs, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { dealsApi } from '../../../_lib/api';
import { isUuidParam } from '../../../_lib/filters';
import { parseReturn } from '../../../_lib/return-to';
import { getI18n } from '../../../../../../lib/i18n/server';
import { ApiState } from '../../../_lib/states';

export default async function EvidenceLineagePage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string; evidenceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getI18n();
  const c = t.m.evidence;
  const { dealId, evidenceId } = await params;
  if (!isUuidParam(dealId) || !isUuidParam(evidenceId)) notFound();
  const result = await dealsApi.lineage(dealId, evidenceId);
  // Back to wherever the record was opened from (validated: same deal only); otherwise the Evidence browser.
  const back = parseReturn((await searchParams)['from'], dealId) ?? { href: `/deals/${dealId}/evidence`, label: c.title };

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link href={back.href} className="text-sm text-muted-foreground hover:underline">
          ← {back.label}
        </Link>
        <Breadcrumbs
          items={[{ href: back.href, label: back.label }, { label: result.kind === 'ok' ? t.fill(c.lineage.sourceRecordCrumb, { id: result.data.evidence.sourceRecordId }) : c.lineage.sourceRecord }]}
          className="text-xs"
        />
      </div>
      {result.kind !== 'ok' ? (
        <ApiState result={result} />
      ) : (
        <>
          <header className="flex flex-col gap-2">
            <h2 className="font-mono text-section font-bold tracking-tight">
              {result.data.evidence.sourceRecordId}
            </h2>
            <div className="flex gap-2">
              <Badge variant="evidence">{result.data.evidence.evidenceType}</Badge>
              <Badge>
                {result.data.connection.mode === 'FIXTURE' ? c.lineage.synthetic : c.lineage.live}
              </Badge>
              <Badge>
                {result.data.evidence.visibility === 'SHARED' ? c.filter.shared : c.filter.buyerOnly}
              </Badge>
            </div>
          </header>

          <Card>
            <CardHeader>
              <CardTitle>{c.lineage.title}</CardTitle>
              <CardDescription>{c.lineage.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="flex flex-col gap-3">
                {lineageTrail(result.data).map((step, index) => (
                  <li key={step.label} className="flex gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border text-xs"
                    >
                      {index + 1}
                    </span>
                    <div className="flex flex-col">
                      <span className="text-xs uppercase tracking-wide text-muted-foreground">
                        {step.label}
                      </span>
                      <span className="font-medium">{step.value}</span>
                      <span className="text-sm text-muted-foreground">{step.detail}</span>
                    </div>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{c.lineage.canonical}</CardTitle>
              <CardDescription>
                {c.lineage.canonicalDescription}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm">
                {Object.entries(result.data.evidence.canonical).map(([field, value]) => (
                  <div key={field} className="contents">
                    <dt className="font-mono text-muted-foreground">{field}</dt>
                    <dd>{value ?? <span className="text-muted-foreground">{c.lineage.missing}</span>}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>

          {result.data.related.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>{c.lineage.otherVersions}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-1 text-sm">
                  {result.data.related.map((edge) => (
                    <li key={`${edge.evidenceId}-${edge.edgeType}`}>
                      <Link
                        href={`/deals/${dealId}/evidence/${edge.evidenceId}`}
                        className="font-mono hover:underline"
                      >
                        {edge.evidenceId}
                      </Link>{' '}
                      <span className="text-muted-foreground">
                        {edge.direction === 'OUTGOING' ? c.lineage.older : c.lineage.newer} · {t.plural(edge.depth, c.lineage.steps)}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}
