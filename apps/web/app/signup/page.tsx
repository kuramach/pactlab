import { AuthFrame } from '../_components/auth-frame';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { publicEnv } from '../../lib/env';
import { getSessionContext } from '../../lib/session';
import { getI18n } from '../../lib/i18n/server';
import { confirmSignup, startSignup } from './actions';

// Per-request: reads cookies and query state.
export const dynamic = 'force-dynamic';

/** The command a developer runs locally to read the latest code: a command, not copy. */
const LOGIN_CODE_COMMAND = 'pnpm login:code';

const inputClass =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

/**
 * Create an organization. It signs in with emailed one-time codes; company
 * SSO (Auth0) can be requested here and is set up with the Pactlab team.
 */
export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string; error?: string }>;
}) {
  const params = await searchParams;
  const t = await getI18n();
  const c = t.m.auth.signup;
  if ((await getSessionContext()).kind === 'signed-in') redirect('/');
  const error = params.error && Object.hasOwn(c.errors, params.error) ? c.errors[params.error as keyof typeof c.errors] : undefined;
  const step = params.step ?? 'details';

  return (
    <AuthFrame>
      <Card className="w-full shadow-xl shadow-navy/10">
        {step === 'pending' || step === 'ready' ? (
          <>
            <CardHeader>
              <CardTitle>{step === 'pending' ? c.pendingTitle : c.readyTitle}</CardTitle>
              <CardDescription>
                {step === 'pending'
                  ? c.pendingDescription
                  : c.readyDescription}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/login" className="text-sm font-medium text-indigo-ink underline">
                {c.goToLogin}
              </Link>
            </CardContent>
          </>
        ) : (
          <>
            <CardHeader>
              <CardTitle>{c.title}</CardTitle>
              <CardDescription>
                {step === 'code'
                  ? `${c.codeDescription}${publicEnv().NEXT_PUBLIC_APP_ENV === 'local' ? ` ${t.fill(c.codeLocal, { command: LOGIN_CODE_COMMAND })}` : ''}`
                  : c.detailsDescription}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              {error ? (
                <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
                  {error}
                </p>
              ) : null}
              {step === 'code' ? (
                <form action={confirmSignup} className="flex flex-col gap-3">
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    {t.m.auth.codeLabel}
                    <input
                      name="code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      autoFocus
                      className={`${inputClass} tracking-[0.4em]`}
                    />
                  </label>
                  <Button type="submit">{c.createOrganization}</Button>
                  <Link href="/signup" className="text-center text-sm underline">
                    {c.startAgain}
                  </Link>
                </form>
              ) : (
                <form action={startSignup} className="flex flex-col gap-3">
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    {c.organizationName}
                    <input name="organizationName" required minLength={2} maxLength={120} autoComplete="organization" className={inputClass} />
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    {c.yourName}
                    <input name="displayName" required maxLength={120} autoComplete="name" className={inputClass} />
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    {c.email}
                    <input name="email" type="email" required autoComplete="email" className={inputClass} />
                  </label>
                  <label className="flex items-start gap-2 text-sm">
                    <input name="ssoRequested" type="checkbox" className="mt-1" />
                    <span>
                      {c.sso} <span className="text-muted-foreground">{c.ssoHint}</span>
                    </span>
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    {c.promoCode} <span className="font-normal text-muted-foreground">{c.optional}</span>
                    <input name="promoCode" maxLength={40} pattern="[A-Za-z0-9-]{4,40}" autoComplete="off" className={`${inputClass} uppercase`} />
                  </label>
                  <Button type="submit">{c.emailMeCode}</Button>
                </form>
              )}
              <p className="text-center text-sm text-muted-foreground">
                {c.haveAccount}{' '}
                <Link href="/login" className="font-medium text-indigo-ink underline">
                  {c.logIn}
                </Link>
              </p>
            </CardContent>
          </>
        )}
      </Card>
    </AuthFrame>
  );
}
