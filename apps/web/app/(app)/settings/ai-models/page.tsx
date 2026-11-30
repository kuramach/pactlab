import { Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader } from '@pactlab/ui';
import { RoutingFlow } from '../../../_components/ai-routing/routing-flow';
import type { ModelChoice, RoutingView } from '../../../_components/ai-routing/routing-graph';
import { apiGet } from '../../deals/_lib/api';
import { ApiState } from '../../deals/_lib/states';
import { getI18n } from '../../../../lib/i18n/server';
import { setOrganizationRoute } from './actions';

/** Settings → AI models (Kumar, 2026-11-19): this organization's routing diagram; owners and admins choose models. */
export default async function AiModelsSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const outcome = (await searchParams)['outcome'];
  const t = await getI18n();
  const c = t.m.appSettings.aiModels;
  const outcomeMessage = typeof outcome === 'string' && Object.hasOwn(c.outcomes, outcome) ? c.outcomes[outcome as keyof typeof c.outcomes] : undefined;
  const result = await apiGet<{ enabled: boolean; canEdit: boolean; choices: ModelChoice[]; routing: RoutingView | null }>('/v1/ai/routing');
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumbs={[{ href: '/', label: c.home }, { href: '/settings', label: c.settings }, { label: c.title }]}
        title={c.title}
        description={c.description}
      />
      {outcomeMessage ? (
        <p role="status" className="rounded-xl border px-3 py-2 text-sm">
          {outcomeMessage}
        </p>
      ) : null}
      <Card section="ai-models">
        <CardHeader>
          <CardTitle>{c.routing}</CardTitle>
          <CardDescription>{c.routingDescription}</CardDescription>
        </CardHeader>
        <CardContent>
          {result.kind !== 'ok' ? (
            <ApiState result={result} />
          ) : result.data.routing ? (
            <RoutingFlow view={result.data.routing} choices={result.data.choices} editable={result.data.canEdit} save={setOrganizationRoute} rolesClearable copy={t.m.aiRouting} />
          ) : (
            <p className="text-sm text-muted-foreground">{c.off}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
