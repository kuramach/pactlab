import type { ApiAccessView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { KeyRound } from 'lucide-react';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../../_components/pager';
import { apiGet } from '../deals/_lib/api';
import { getI18n } from '../../../lib/i18n/server';
import { revokeMemberGrant, setApiAccess } from './api-access-actions';

const day = (iso: string) => iso.slice(0, 10);

/**
 * Settings → API access (T-128), for organization owners and admins: switch the API on or off
 * for everyone, and see and remove every member's API sign-ins. Each one is a person's own grant.
 */
export async function ApiAccessCard({ search }: { search: Record<string, string | string[] | undefined> }) {
  const position = readPage(search, 'api');
  const result = await apiGet<ApiAccessView>(`/v1/organization/api-access?${pageApiQuery(position)}`);
  if (result.kind !== 'ok') return null;
  const { enabled, grants } = result.data;
  const t = await getI18n();
  const c = t.m.appSettings.apiAccess;
  return (
    <Card id="api-access" section="api-access">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="h-4 w-4" aria-hidden /> {c.title}
        </CardTitle>
        <CardDescription>{c.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <form action={setApiAccess.bind(null, !enabled)} className="flex flex-wrap items-center gap-3 text-sm">
          <Badge variant={enabled ? 'calculation' : 'neutral'}>{enabled ? c.on : c.off}</Badge>
          <Button type="submit" size="sm" variant="outline">
            {enabled ? c.turnOff : c.turnOn}
          </Button>
        </form>
        {grants.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">{c.none}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border" aria-label={c.listLabel}>
            {grants.items.map((grant) => (
              <li key={grant.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-2 font-medium">
                    {grant.clientName}
                    {grant.scopes.includes('api:write') ? <Badge variant="neutral">{c.writes}</Badge> : <Badge variant="neutral">{c.readOnly}</Badge>}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {grant.personName}
                    {grant.personEmail ? ` (${grant.personEmail})` : ''} · {t.fill(c.signedIn, { date: day(grant.createdAt) })} · {grant.lastUsedAt ? t.fill(c.lastUsed, { date: day(grant.lastUsedAt) }) : c.notUsed}
                  </span>
                </span>
                <form action={revokeMemberGrant.bind(null, grant.id)}>
                  <Button type="submit" size="sm" variant="ghost" aria-label={t.fill(c.removeLabel, { client: grant.clientName, person: grant.personName })}>
                    {c.remove}
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <Pager label={c.pages} base="/settings/organization" links={pagerLinks({ ...grants, itemCount: grants.items.length }, position, keepParams(search), 'api')} />
      </CardContent>
    </Card>
  );
}
