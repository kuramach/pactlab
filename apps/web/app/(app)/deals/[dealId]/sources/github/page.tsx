import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getI18n } from '../../../../../../lib/i18n/server';
import { dealsApi } from '../../../_lib/api';
import { isUuidParam } from '../../../_lib/filters';
import { ConnectGitHubForm } from './connect-form';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

/** Connect a seller repository live: Pactlab's GitHub App or a read-only token. */
export default async function ConnectGitHubPage({ params }: { params: Promise<{ dealId: string }> }) {
  const { dealId } = await params;
  const t = await getI18n();
  const c = t.m.sources.github;
  if (!isUuidParam(dealId)) notFound();
  const app = await dealsApi.githubApp();
  const installUrl = app.kind === 'ok' ? app.data.installUrl : null;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <Link href={`/deals/${dealId}/sources`} className="text-sm text-muted-foreground hover:underline">
          {c.back}
        </Link>
        <h2 className="text-lg font-semibold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">{c.description}</p>
      </header>
      <Card>
        <CardHeader>
          <CardTitle>{c.accessTitle}</CardTitle>
          <CardDescription>
            {installUrl ? c.chooseApp : c.noApp}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ConnectGitHubForm dealId={dealId} installUrl={installUrl} copy={c.form} lookbackCopy={t.m.sources.lookback} />
        </CardContent>
      </Card>
    </div>
  );
}
