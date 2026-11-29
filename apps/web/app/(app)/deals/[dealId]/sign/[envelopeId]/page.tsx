import { isUuid } from '@pactlab/domain';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState } from '@pactlab/ui';
import Link from 'next/link';
import { getI18n } from '../../../../../../lib/i18n/server';
import { apiPost } from '../../../_lib/api';

export const dynamic = 'force-dynamic';

/**
 * Embedded signing (T-136): the signatory signs inside Pactlab, in the provider's own signing
 * session, without leaving the pact. The session link is short-lived and opened for the caller
 * only, after Pactlab has checked that they are this envelope's signatory.
 */
export default async function SignPage({ params }: { params: Promise<{ dealId: string; envelopeId: string }> }) {
  const t = await getI18n();
  const c = t.m.sign;
  const { dealId, envelopeId } = await params;
  if (!isUuid(dealId) || !isUuid(envelopeId)) return <EmptyState title={c.notFound.title} description={c.notFound.description} />;
  const session = await apiPost<{ url: string }>(`/v1/deals/${dealId}/signing/${envelopeId}/session`, {});
  if (session.kind !== 'ok' || !session.data.url.startsWith('https://')) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{c.failed.title}</CardTitle>
          <CardDescription>{(c.reasons as Readonly<Record<string, string>>)[session.kind] ?? c.failed.fallback}</CardDescription>
        </CardHeader>
        <CardContent className="flex gap-4 text-sm">
          <Link className="font-semibold text-indigo-ink underline" href={`/deals/${dealId}/loi`}>
            {c.failed.loi}
          </Link>
          <Link className="font-semibold text-indigo-ink underline" href={`/deals/${dealId}/closing`}>
            {c.failed.closing}
          </Link>
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        {c.intro}{' '}
        <Link className="font-semibold text-indigo-ink underline" href={`/deals/${dealId}/loi`}>
          {c.leave}
        </Link>
      </p>
      <iframe title={c.frameTitle} src={session.data.url} className="h-[80vh] w-full rounded-lg border border-border bg-white" allow="clipboard-write" referrerPolicy="no-referrer" />
    </div>
  );
}
