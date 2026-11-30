import type { DeviceCheckView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { CheckCircle2, TerminalSquare } from 'lucide-react';
import { redirect } from 'next/navigation';
import { AuthFrame } from '../_components/auth-frame';
import { authApi, nativeSessionToken } from '../../lib/native-session';
import { getI18n } from '../../lib/i18n/server';
import { getSessionContext } from '../../lib/session';
import { Slots } from '../(app)/deals/_lib/slots';
import { decideDevice } from './actions';

export const dynamic = 'force-dynamic';

/** The shape of a device code as a field's placeholder: a format, not copy. */
const CODE_EXAMPLE = 'BCDF-GHJK';

/**
 * Sign in a script (T-128, RFC 8628 device authorization): the script shows a code and this
 * address; the person, signed in here, checks the code and approves. The script then gets an
 * API token of its own, for this person and organization, revocable in Settings.
 */
export default async function DevicePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const t = await getI18n();
  const c = t.m.auth.device;
  const code = typeof query['code'] === 'string' ? query['code'].slice(0, 32) : '';
  const done = query['done'];
  const here = code ? `/device?${new URLSearchParams({ code })}` : '/device';
  const session = await getSessionContext();
  if (session.kind !== 'signed-in') redirect(`/login?${new URLSearchParams({ returnTo: here })}`);

  if (done === 'approved' || done === 'declined') {
    return (
      <AuthFrame>
        <Card className="w-full shadow-xl shadow-navy/10">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-indigo-ink" aria-hidden /> {done === 'approved' ? c.approvedTitle : c.declinedTitle}
            </CardTitle>
            <CardDescription>
              {done === 'approved'
                ? c.approvedDescription
                : c.declinedDescription}
            </CardDescription>
          </CardHeader>
        </Card>
      </AuthFrame>
    );
  }

  if (!code) {
    return (
      <AuthFrame>
        <Card className="w-full shadow-xl shadow-navy/10">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TerminalSquare className="h-5 w-5 text-indigo-ink" aria-hidden /> {c.title}
            </CardTitle>
            <CardDescription>{c.enterDescription}</CardDescription>
          </CardHeader>
          <CardContent>
            <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
              <label className="flex flex-col gap-1 font-medium">
                {c.code}
                <input name="code" required maxLength={16} autoComplete="off" autoCapitalize="characters" placeholder={CODE_EXAMPLE} className="rounded-md border border-border bg-background px-3 py-2 font-mono uppercase tracking-widest" />
              </label>
              <Button type="submit">{c.continue}</Button>
            </form>
          </CardContent>
        </Card>
      </AuthFrame>
    );
  }

  const token = await nativeSessionToken();
  let view: DeviceCheckView;
  if (!token) {
    view = { kind: 'error', message: c.notAvailable };
  } else {
    const checked = await authApi('/v1/oauth/device/check', { userCode: code }, token);
    view = checked.status === 200 ? (checked.data as DeviceCheckView) : { kind: 'error', message: c.checkFailed };
  }
  if (view.kind === 'choose-organization') redirect(`/select-organization?${new URLSearchParams({ returnTo: here })}`);

  return (
    <AuthFrame>
      <Card className="w-full shadow-xl shadow-navy/10">
        {view.kind === 'error' ? (
          <CardHeader>
            <CardTitle>{c.errorTitle}</CardTitle>
            <CardDescription>{view.message}</CardDescription>
            <a href="/device" className="text-sm font-medium text-indigo-ink underline">
              {c.enterAnother}
            </a>
          </CardHeader>
        ) : (
          <>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <TerminalSquare className="h-5 w-5 text-indigo-ink" aria-hidden /> {t.fill(c.letUse, { client: view.client.name })}
              </CardTitle>
              <CardDescription>
                <Slots
                  text={c.wants}
                  slots={{
                    client: view.client.verified ? view.client.name : t.fill(c.unverified, { client: view.client.name }),
                    organization: <strong>{session.organization?.name ?? c.yourOrganization}</strong>,
                    name: session.displayName,
                    code: <code className="font-mono text-base font-semibold tracking-widest text-foreground">{view.userCode}</code>,
                  }}
                />
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5 text-sm">
              {query['failed'] ? (
                <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2">
                  {c.failed}
                </p>
              ) : null}
              <div className="flex flex-col gap-2">
                <p className="font-semibold">{c.willBeAbleTo}</p>
                <ul className="flex flex-col gap-2">
                  {view.scopes.map((entry) => (
                    <li key={entry.scope} className="flex gap-2">
                      <Badge variant="neutral" className="shrink-0 font-mono">
                        {entry.scope}
                      </Badge>
                      <span>{entry.description}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-muted-foreground">
                  {c.limits}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <form action={decideDevice.bind(null, view.userCode, true)}>
                  <Button type="submit">{c.approve}</Button>
                </form>
                <form action={decideDevice.bind(null, view.userCode, false)}>
                  <Button type="submit" variant="outline">
                    {c.deny}
                  </Button>
                </form>
              </div>
            </CardContent>
          </>
        )}
      </Card>
    </AuthFrame>
  );
}
