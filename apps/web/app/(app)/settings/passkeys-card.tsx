import type { PasskeysView } from '@pactlab/contracts';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState } from '@pactlab/ui';
import { Fingerprint } from 'lucide-react';
import { passkeyOfferPending } from '../../../lib/native-session';
import { apiGet } from '../deals/_lib/api';
import { getI18n } from '../../../lib/i18n/server';
import { dismissPasskeyOffer, removePasskey } from './passkey-actions';
import { PasskeyAdd } from './passkey-add';

const WHERE: Record<string, 'device' | 'phone' | 'key'> = {
  internal: 'device',
  hybrid: 'phone',
  usb: 'key',
  nfc: 'key',
  ble: 'key',
};
/** Settings → Sign-in (T-108): the person's passkeys, for email-code organizations. */
export async function PasskeysCard() {
  const result = await apiGet<PasskeysView>('/v1/me/passkeys');
  if (result.kind !== 'ok') return null;
  const { passkeys, canAdd } = result.data;
  const t = await getI18n();
  const c = t.m.appSettings.passkeys;
  return (
    <Card id="sign-in" section="sign-in">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Fingerprint className="h-4 w-4" aria-hidden /> {c.title}
        </CardTitle>
        <CardDescription>{c.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {passkeys.length > 0 ? (
          <ul
            className="divide-y divide-border rounded-lg border border-border"
            aria-label={c.listLabel}
          >
            {passkeys.map((key) => {
              const where = key.transports[0] ? WHERE[key.transports[0]] : undefined;
              return (
                <li
                  key={key.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm"
                >
                  <span className="flex flex-col">
                    <span className="font-medium">{key.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {t.fill(c.added, { date: t.date(key.createdAt) })}
                      {where ? ` ${c.where[where]}` : ''} ·{' '}
                      {key.lastUsedAt
                        ? t.fill(c.lastUsed, { date: t.date(key.lastUsedAt) })
                        : c.notUsed}
                    </span>
                  </span>
                  <form action={removePasskey.bind(null, key.id)}>
                    <Button
                      type="submit"
                      size="sm"
                      variant="ghost"
                      aria-label={t.fill(c.removeLabel, { name: key.name })}
                    >
                      {c.remove}
                    </Button>
                  </form>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState title={c.none} description={c.noneNote} action={canAdd ? <PasskeyAdd copy={c.add} /> : undefined} />
        )}
        {canAdd ? (
          passkeys.length > 0 ? <PasskeyAdd copy={c.add} /> : null
        ) : passkeys.length >= 10 ? (
          <p className="text-sm text-muted-foreground">{c.max}</p>
        ) : (
          <p className="text-sm text-muted-foreground">{c.needEmail}</p>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * The one-time offer after an email sign-in (T-108): shown for 15 minutes after signing in,
 * until a passkey is added or the person says "Not now" (remembered on their account).
 */
export async function PasskeyOffer() {
  if (!(await passkeyOfferPending())) return null;
  const result = await apiGet<PasskeysView>('/v1/me/passkeys');
  if (result.kind !== 'ok' || !result.data.offer || !result.data.canAdd) return null;
  const c = (await getI18n()).m.appSettings.passkeys;
  return (
    <aside
      aria-label={c.add.add}
      className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-indigo/30 bg-indigo/5 px-4 py-3 text-sm"
    >
      <Fingerprint className="h-5 w-5 text-indigo-ink" aria-hidden />
      <span className="mr-auto">
        <span className="font-semibold">{c.offerTitle}</span> {c.offerBody}
      </span>
      <PasskeyAdd compact copy={c.add} />
      <form action={dismissPasskeyOffer}>
        <Button type="submit" size="sm" variant="ghost">
          {c.notNow}
        </Button>
      </form>
    </aside>
  );
}
