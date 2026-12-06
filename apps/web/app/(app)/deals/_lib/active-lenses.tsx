import type { LensSelectionStampView, PactLensesView } from '@pactlab/contracts';
import { PACK_LENSES } from '@pactlab/domain';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import type { I18n } from '../../../../lib/i18n';

/**
 * The pact's active lens selection for the investment committee (T-218): each lens, whether it is on, where that came
 * from, and the reason for any override. Shown only when the pact's company type has lenses.
 */
export function ActiveLenses({ view, t }: { view: PactLensesView; t: I18n }) {
  const w = t.m.lenses;
  if (view.lenses.length === 0) return null;
  const on = view.lenses.filter((entry) => entry.enabled);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{w.ic.title}</CardTitle>
        <CardDescription>{w.ic.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        {on.length === 0 ? <p className="text-muted-foreground">{w.ic.none}</p> : null}
        <ul className="flex flex-col gap-2">
          {view.lenses.map((entry) => (
            <li key={entry.lens.id} className="flex flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{entry.lens.title}</span>
                <Badge variant={entry.enabled ? 'calculation' : 'neutral'}>{entry.enabled ? w.on : w.off}</Badge>
                <span className="text-xs text-muted-foreground">{w.sources[entry.source]}</span>
              </span>
              {entry.choice?.reason ? <span className="text-xs text-muted-foreground">{t.fill(w.pact.reason, { reason: entry.choice.reason })}</span> : null}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/** The selection a valuation run ran under (T-218), as stamped on the run: never recomputed from today's selection. */
export function RunLenses({ stamp, t }: { stamp: LensSelectionStampView | null | undefined; t: I18n }) {
  const w = t.m.lenses;
  if (stamp === undefined) return null;
  const on = stamp?.lenses.filter((entry) => entry.enabled) ?? [];
  return (
    <p className="text-xs text-muted-foreground">
      <span className="font-medium">{w.run.title}: </span>
      {stamp === null ? w.run.before : on.length === 0 ? w.run.none : on.map((entry) => `${PACK_LENSES[entry.id]?.title ?? entry.id} (${t.fill(w.help.version, { version: entry.version })})`).join(' · ')}
    </p>
  );
}
