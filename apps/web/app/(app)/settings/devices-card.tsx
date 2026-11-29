import type { SessionPolicyView, SignedInDevicesView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { MonitorSmartphone } from 'lucide-react';
import { apiGet } from '../deals/_lib/api';
import { setSessionPolicy, signOutDevice, signOutOtherDevices } from './devices-actions';
import { getI18n } from '../../../lib/i18n/server';

const POLICY_KEYS: Record<SessionPolicyView['maxTrustedHours'], 'off' | 'day' | 'week' | 'month'> = { 0: 'off', 24: 'day', 168: 'week', 720: 'month' };
const selectClass = 'rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/**
 * Settings → Signed-in devices (T-112): where you are signed in, which devices you trusted
 * for a longer sign-in, and for admins the organization's limit on that.
 */
export async function DevicesCard() {
  const [devices, policy] = await Promise.all([apiGet<SignedInDevicesView>('/v1/me/sessions'), apiGet<SessionPolicyView>('/v1/organization/session-policy')]);
  if (devices.kind !== 'ok') return null;
  const t = await getI18n();
  const c = t.m.appSettings.devices;
  const when = (iso: string) => `${t.dateTime(iso)} UTC`;
  const others = devices.data.devices.filter((device) => !device.current).length;
  return (
    <Card id="devices" section="devices">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MonitorSmartphone className="h-4 w-4" aria-hidden /> {c.title}
        </CardTitle>
        <CardDescription>{c.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ul className="divide-y divide-border rounded-lg border border-border" aria-label={c.title}>
          {devices.data.devices.map((device) => (
            <li key={device.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
              <span className="flex flex-col">
                <span className="flex items-center gap-2 font-medium">
                  {device.deviceLabel ?? c.aBrowser}
                  {device.current ? <Badge variant="calculation">{c.thisDevice}</Badge> : null}
                  {device.trusted ? <Badge variant="reviewed">{c.trusted}</Badge> : null}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t.fill(c.times, { signedIn: when(device.signedInAt), lastActive: when(device.lastSeenAt), until: when(device.expiresAt) })}
                </span>
              </span>
              <form action={signOutDevice.bind(null, device.id, device.current)}>
                <Button type="submit" size="sm" variant="ghost" aria-label={t.fill(device.current ? c.endLabelCurrent : c.endLabel, { device: device.deviceLabel ?? c.aBrowserLower })}>
                  {c.end}
                </Button>
              </form>
            </li>
          ))}
        </ul>
        {others > 0 ? (
          <form action={signOutOtherDevices}>
            <Button type="submit" variant="outline">
              {c.endOthers}
            </Button>
          </form>
        ) : null}
        {policy.kind === 'ok' && policy.data.canEdit ? (
          <form action={setSessionPolicy} className="flex flex-wrap items-end gap-3 border-t border-border pt-4">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {c.longest}
              <select name="maxTrustedHours" defaultValue={String(policy.data.maxTrustedHours)} className={selectClass}>
                {(Object.keys(POLICY_KEYS) as unknown as SessionPolicyView['maxTrustedHours'][]).map((hours) => (
                  <option key={hours} value={hours}>
                    {c.policy[POLICY_KEYS[hours]]}
                  </option>
                ))}
              </select>
            </label>
            <Button type="submit" variant="outline">
              {c.saveLimit}
            </Button>
          </form>
        ) : policy.kind === 'ok' ? (
          <p className="text-sm text-muted-foreground">{t.fill(c.allows, { limit: t.inText(c.policy[POLICY_KEYS[policy.data.maxTrustedHours]]) })}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}
