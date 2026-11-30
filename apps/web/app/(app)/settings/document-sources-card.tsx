import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, ProviderButton } from '@pactlab/ui';
import { apiGet } from '../deals/_lib/api';
import { getI18n } from '../../../lib/i18n/server';
import { connectDocumentSource, disconnectDocumentSource } from './document-sources-actions';

interface DocumentConnection {
  provider: 'google-drive' | 'onedrive';
  label: string;
  available: boolean;
  connected: { accountName: string; connectedAt: string } | null;
}

const OUTCOME_KEYS = {
  'document-source-connected': 'connected',
  'document-source-disconnected': 'disconnected',
  'document-source-cancelled': 'cancelled',
  'document-source-failed': 'failed',
  'document-source-unavailable': 'unavailable',
} as const;

/**
 * Settings → Document sources (T-147): the organization signs in to Google Drive or OneDrive / SharePoint
 * once, read-only, and every pact can add folders from it. Hidden where neither provider is set up here.
 */
export async function DocumentSourcesCard({ outcome }: { outcome?: string | undefined }) {
  const result = await apiGet<{ items: DocumentConnection[]; canEdit: boolean }>('/v1/organization/document-connections');
  if (result.kind !== 'ok') return null;
  const items = result.data.items.filter((item) => item.available);
  if (items.length === 0) return null;
  const { canEdit } = result.data;
  const t = await getI18n();
  const c = t.m.appSettings.documentSources;
  const outcomeKey = outcome ? (OUTCOME_KEYS as Record<string, keyof typeof c.outcomes>)[outcome] : undefined;
  return (
    <Card id="document-sources" section="document-sources">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {outcomeKey ? (
          <p role="status" className="rounded-md border border-border bg-muted px-3 py-2">
            {c.outcomes[outcomeKey]}
          </p>
        ) : null}
        <p className="text-muted-foreground">{c.googleDrive}</p>
        <ul className="divide-y divide-border rounded-lg border border-border" aria-label={c.title}>
          {items.map((item) => (
            <li key={item.provider} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{item.label}</span>
                {item.connected ? (
                  <>
                    <Badge variant="reviewed">{t.fill(c.connectedAccount, { account: item.connected.accountName })}</Badge>
                    <span className="text-muted-foreground">{t.fill(c.since, { date: item.connected.connectedAt.slice(0, 10) })}</span>
                  </>
                ) : (
                  <span className="text-muted-foreground">{c.notConnected}</span>
                )}
              </span>
              {canEdit ? (
                <form action={item.connected ? disconnectDocumentSource : connectDocumentSource}>
                  <input type="hidden" name="provider" value={item.provider} />
                  {item.connected ? (
                    <Button type="submit" size="sm" variant="outline">
                      {c.disconnect}
                    </Button>
                  ) : (
                    // The organization signs in to Microsoft: Sign in with Microsoft as published (T-203).
                    <ProviderButton type="submit" size="sm" provider={item.provider} action="sign-in" label={t.fill(c.connect, { provider: item.label })} locale={t.locale} />
                  )}
                </form>
              ) : item.connected ? null : (
                <span className="text-muted-foreground">{c.adminConnects}</span>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
