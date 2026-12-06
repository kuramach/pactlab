import type { OrgLensDefaultsView } from '@pactlab/contracts';
import { COMPANY_TYPE_LABELS, type CompanyType } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import type { I18n } from '../../../lib/i18n';
import { getI18n } from '../../../lib/i18n/server';
import { apiGet } from '../deals/_lib/api';
import { LensHelp } from '../deals/_lib/lens-help';
import { setOrgLensDefault } from './lens-actions';

/**
 * The organization's lens defaults (T-218): per company type, each lens with the registry's help and whether new pacts
 * start with it on. The same posture as the organization's Deal Criticals: org standards are pact defaults.
 */
export async function LensDefaultsCard({ failed }: { failed: boolean }) {
  const t = await getI18n();
  const result = await apiGet<OrgLensDefaultsView>('/v1/organization/lenses');
  if (result.kind !== 'ok') return null;
  return <LensDefaultsView view={result.data} t={t} failed={failed} />;
}

/** The card itself, from the API's view. */
export function LensDefaultsView({ view, t, failed }: { view: OrgLensDefaultsView; t: I18n; failed: boolean }) {
  const w = t.m.lenses;
  return (
    <Card id="lenses" section="deal-style">
      <CardHeader>
        <CardTitle>{w.org.title}</CardTitle>
        <CardDescription>{w.org.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {failed ? (
          <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
            {t.m.common.outcomes.error}
          </p>
        ) : null}
        {view.items.length === 0 ? <p className="text-sm text-muted-foreground">{w.org.empty}</p> : null}
        {view.items.map((item) => (
          <section key={item.companyType} className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold">{COMPANY_TYPE_LABELS[item.companyType as CompanyType] ?? item.companyType}</h3>
            {item.lenses.map((entry) => (
              <div key={entry.lens.id} className="flex flex-col gap-3 rounded-lg border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{entry.lens.title}</span>
                  <Badge variant={entry.enabled ? 'calculation' : 'neutral'}>{entry.enabled ? w.on : w.off}</Badge>
                  <span className="text-xs text-muted-foreground">{w.sources[entry.source]}</span>
                </div>
                <LensHelp lens={entry.lens} words={w} />
                {view.canEdit ? (
                  <form action={setOrgLensDefault.bind(null, item.companyType, entry.lens.id, !entry.enabled)}>
                    <Button type="submit" size="sm" variant={entry.enabled ? 'outline' : 'default'}>
                      {entry.enabled ? w.org.turnOff : w.org.turnOn}
                    </Button>
                  </form>
                ) : null}
              </div>
            ))}
          </section>
        ))}
        {view.canEdit ? null : <p className="text-xs text-muted-foreground">{w.org.adminOnly}</p>}
      </CardContent>
    </Card>
  );
}
