import type { ConnectedAppView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { Plug } from 'lucide-react';
import { apiGet } from '../deals/_lib/api';
import { getI18n } from '../../../lib/i18n/server';
import { disconnectApp } from './connected-apps-actions';

const day = (iso: string) => iso.slice(0, 10);

/** The path shown as a link's text: an address, not copy. */
const DEVICE_PATH = '/device';

/** Settings → Connected apps (T-084, T-128): AI apps over MCP, and scripts and apps over the API, that you let use your pacts. */
export async function ConnectedAppsCard({ mcpAddress }: { mcpAddress: string }) {
  const result = await apiGet<{ apps: ConnectedAppView[] }>('/v1/me/connected-apps');
  if (result.kind !== 'ok') return null;
  const { apps } = result.data;
  const t = await getI18n();
  const c = t.m.appSettings.connectedApps;
  return (
    <Card id="connected-apps" section="connected-apps">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Plug className="h-4 w-4" aria-hidden /> {c.title}
        </CardTitle>
        <CardDescription>
          {c.description} {c.addApp} <code className="font-mono text-foreground">{mcpAddress}</code>. {c.scripts}{' '}
          <a href="/device" className="font-medium text-indigo-ink underline">
            {DEVICE_PATH}
          </a>
          .
        </CardDescription>
      </CardHeader>
      <CardContent>
        {apps.length === 0 ? (
          <p className="text-sm text-muted-foreground">{c.none}</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border" aria-label={c.listLabel}>
            {apps.map((app) => (
              <li key={app.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-2 font-medium">
                    {app.clientName}
                    {app.scopes.includes('mcp:confidential') ? <Badge variant="neutral">{c.confidential}</Badge> : null}
                    {app.scopes.includes('mcp:propose') ? <Badge variant="neutral">{c.suggests}</Badge> : null}
                    {app.scopes.includes('api:read') ? <Badge variant="neutral">{c.api}</Badge> : null}
                    {app.scopes.includes('api:write') ? <Badge variant="neutral">{c.apiChanges}</Badge> : null}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {app.clientHost ? `${app.clientHost} · ` : ''}
                    {app.organizationName} · {t.fill(c.connected, { date: day(app.createdAt) })} · {app.lastUsedAt ? t.fill(c.lastUsed, { date: day(app.lastUsedAt) }) : c.notUsed}
                  </span>
                </span>
                <form action={disconnectApp.bind(null, app.id)}>
                  <Button type="submit" size="sm" variant="ghost" aria-label={t.fill(c.disconnectLabel, { client: app.clientName })}>
                    {c.disconnect}
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
