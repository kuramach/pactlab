import type { PactLensesView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import type { I18n } from '../../../../../lib/i18n';
import { LensHelp } from '../../_lib/lens-help';
import { setPactLens } from './lens-actions';

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/**
 * The pact's lenses (T-218): each lens its company type offers, with the registry's help, whether it is on, where that
 * came from (the organization's default, the starting choice, an override with its author and reason), and the switch.
 * Buyer-confidential: the API answers a counterparty 403 and the card is not shown.
 */
export function PactLensesCard({ view, dealId, t, problem }: { view: PactLensesView; dealId: string; t: I18n; problem: 'reason' | 'failed' | null }) {
  const w = t.m.lenses;
  if (view.lenses.length === 0) return null;
  return (
    <Card id="lenses">
      <CardHeader>
        <CardTitle>{w.pact.title}</CardTitle>
        <CardDescription>{w.pact.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {problem ? (
          <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
            {problem === 'reason' ? w.pact.reasonLabel : t.m.common.outcomes.error}
          </p>
        ) : null}
        {view.lenses.map((entry) => (
          <div key={entry.lens.id} className="flex flex-col gap-3 rounded-lg border border-border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{entry.lens.title}</span>
              <Badge variant={entry.enabled ? 'calculation' : 'neutral'}>{entry.enabled ? w.on : w.off}</Badge>
              <span className="text-xs text-muted-foreground">{w.sources[entry.source]}</span>
              <span className="text-xs text-muted-foreground">{t.fill(w.pact.defaultIs, { state: entry.defaultEnabled ? w.on : w.off })}</span>
            </div>
            <LensHelp lens={entry.lens} words={w} />
            {entry.choice ? (
              <p className="text-xs text-muted-foreground">
                {t.fill(w.pact.setBy, { name: entry.choice.setByName ?? w.pact.someone, date: t.date(entry.choice.setAt) })}
                {entry.choice.reason ? ` · ${t.fill(w.pact.reason, { reason: entry.choice.reason })}` : null}
              </p>
            ) : null}
            {view.canOverride ? (
              <form action={setPactLens.bind(null, dealId, entry.lens.id, !entry.enabled)} className="flex flex-col gap-2">
                <label className="flex flex-col gap-1 text-xs font-medium">
                  {w.pact.reasonLabel}
                  <textarea name="reason" required minLength={3} maxLength={1000} rows={2} className={inputClass} />
                </label>
                <div>
                  <Button type="submit" size="sm" variant={entry.enabled ? 'outline' : 'default'}>
                    {entry.enabled ? w.pact.switchOff : w.pact.switchOn}
                  </Button>
                </div>
              </form>
            ) : (
              <p className="text-xs text-muted-foreground">{w.pact.readOnly}</p>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
