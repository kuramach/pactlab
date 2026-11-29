import { PageHeader, Badge, Card, CardContent, CardHeader, CardTitle, EmptyState } from '@pactlab/ui';
import { getSessionPermissions } from '../../../../lib/session';
import { getI18n } from '../../../../lib/i18n/server';
import { controlsByArea, openGaps, statusLabel, statusVariant } from '../_lib/controls';

/**
 * Organization settings: the pilot control register an administrator walks a
 * design partner through. Each control links to the runbook that governs it;
 * open gaps are listed first and block calling the pilot ready.
 */
export default async function SettingsPage() {
  const permissions = await getSessionPermissions();
  const c = (await getI18n()).m.appSettings.controls;
  if (!permissions.has('ORG_ADMIN')) {
    return (
      <EmptyState
        title={c.adminsOnly}
        description={c.adminsOnlyDescription}
      />
    );
  }

  const gaps = openGaps();
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader
        breadcrumbs={[{ href: '/', label: c.home }, { href: '/settings', label: c.settings }, { label: c.title }]}
        title={c.title}
        description={c.description}
      />

      {gaps.length > 0 ? (
        <Card section="controls-gaps">
          <CardHeader>
            <CardTitle>{c.openGaps}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="list-disc pl-5 text-sm text-red-800">
              {gaps.map((control) => (
                <li key={control.id}>
                  {control.title}: {control.summary}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {controlsByArea().map((group) => (
        <Card key={group.area} section="controls">
          <CardHeader>
            <CardTitle>{group.area}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border text-sm">
              {group.controls.map((control) => (
                <li key={control.id} className="flex flex-wrap items-start gap-2 py-2">
                  <span className="mr-auto font-medium">{control.title}</span>
                  <Badge variant={statusVariant(control.status)}>
                    {statusLabel(control.status)}
                  </Badge>
                  <p className="w-full text-muted-foreground">{control.summary}</p>
                  <code className="w-full text-xs text-muted-foreground">{control.runbook}</code>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
