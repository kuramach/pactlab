import { APPEARANCES, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Notice, type Appearance } from '@pactlab/ui';
import type { I18n } from '../../../lib/i18n';
import { setAppearance } from './appearance-actions';

/** Settings → Appearance (T-213h, review item 28): light, dark, or the same as the device. */
export function AppearanceCard({ t, outcome, chosen }: { t: I18n; outcome: string | undefined; chosen: Appearance }) {
  const words = t.m.settings.appearance;
  const notice = outcome === 'appearance-saved' ? words.saved : outcome === 'appearance-failed' ? words.failed : null;
  return (
    <Card id="appearance">
      <CardHeader>
        <CardTitle>{words.title}</CardTitle>
        <CardDescription>{words.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {notice ? <Notice tone={notice === words.failed ? 'warning' : 'success'}>{notice}</Notice> : null}
        <form action={setAppearance} className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 font-medium">
            {words.label}
            <select name="appearance" defaultValue={chosen} className="rounded-md border border-border bg-background px-2 py-1">
              {APPEARANCES.map((appearance) => (
                <option key={appearance} value={appearance}>
                  {words.options[appearance]}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" size="sm" variant="outline">
            {words.save}
          </Button>
        </form>
        <p className="text-muted-foreground">{words.onThisDevice}</p>
      </CardContent>
    </Card>
  );
}
