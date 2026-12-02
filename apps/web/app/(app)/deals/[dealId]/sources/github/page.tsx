import { Card, CardContent, CardDescription, CardHeader, CardTitle, ProviderButton } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getI18n } from '../../../../../../lib/i18n/server';
import { dealsApi } from '../../../_lib/api';
import { isUuidParam } from '../../../_lib/filters';
import { OutcomeBanner } from '../../../_lib/outcome';
import { connectAccount } from './account-actions';
import { ConnectGitHubForm } from './connect-form';

const inputClass = 'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

/** Connect a seller repository live: Pactlab's GitHub App or a read-only token. */
export default async function ConnectGitHubPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<{ account?: string }> }) {
  const { dealId } = await params;
  const { account } = await searchParams;
  const t = await getI18n();
  const c = t.m.sources.github;
  const r = t.m.sources.repositories;
  if (!isUuidParam(dealId)) notFound();
  const app = await dealsApi.githubApp();
  const installUrl = app.kind === 'ok' ? app.data.installUrl : null;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <Link href={`/deals/${dealId}/sources`} className="text-sm text-muted-foreground hover:underline">
          {c.back}
        </Link>
        <h2 className="text-section font-bold tracking-tight">{c.title}</h2>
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
      <Card id="account">
        <CardHeader>
          <CardTitle>{r.accountTitle}</CardTitle>
          <CardDescription>{r.accountDescription}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <OutcomeBanner outcome={account} messages={r.outcomes} t={t} />
          <form action={connectAccount.bind(null, dealId)} className="flex flex-col gap-4 text-sm">
            <label className="flex flex-col gap-1 font-medium">
              {r.owner}
              <input name="owner" required placeholder={r.ownerPlaceholder} autoComplete="off" className={inputClass} />
            </label>
            <fieldset className="flex flex-col gap-2">
              <legend className="font-medium">{r.method}</legend>
              {(['APP', 'TOKEN', 'PUBLIC'] as const).map((method) => (
                <label key={method} className="flex items-center gap-2">
                  <input type="radio" name="method" value={method} defaultChecked={method === (installUrl ? 'APP' : 'TOKEN')} disabled={method === 'APP' && !installUrl} />
                  {r.methods[method]}
                </label>
              ))}
            </fieldset>
            <label className="flex flex-col gap-1 font-medium">
              {r.list}
              <textarea name="repositories" rows={4} placeholder={c.form.repositoryPlaceholder} className={inputClass} />
              <span className="text-xs font-normal text-muted-foreground">{r.listHint}</span>
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {r.token}
              <input name="token" type="password" autoComplete="off" className={inputClass} />
            </label>
            <div>
              <ProviderButton type="submit" provider="github" action="connect" label={r.connect} locale={t.locale} />
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
