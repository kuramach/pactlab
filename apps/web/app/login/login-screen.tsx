import { AuthFrame, type AuthBrand } from '../_components/auth-frame';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { redirect } from 'next/navigation';
import { loginPath, safeReturnTo } from '../../lib/auth-flow';
import { auth0 } from '../../lib/auth0';
import { publicEnv } from '../../lib/env';
import { getSessionContext } from '../../lib/session';
import { requestCode, submitCode } from './actions';
import { TRUST_CHOICES, TRUST_FIELD_ID } from '../../lib/device-label';
import { getI18n } from '../../lib/i18n/server';
import { Slots } from '../(app)/deals/_lib/slots';
import { PasskeySignIn } from './passkey-sign-in';

/** The command a developer runs locally to read the latest code: a command, not copy. */
const LOGIN_CODE_COMMAND = 'pnpm login:code';

const inputClass =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

export type LoginParams = { returnTo?: string | string[]; step?: string; error?: string; reauth?: string; ended?: string };

/**
 * The sign-in screen: Pactlab's (`/login`), or an organization's own (`/login/<slug>`, T-123),
 * which wears its logo and colors and keeps that page through the code step.
 */
export async function LoginScreen({ params, brand }: { params: LoginParams; brand?: AuthBrand & { slug: string } }) {
  const t = await getI18n();
  const { auth } = t.m;
  const c = auth.login;
  const returnTo = safeReturnTo(params.returnTo);
  // A step-up (T-112) asks a signed-in person to sign in again before a sensitive action.
  const reauth = params.reauth === '1';
  if (!reauth && (await getSessionContext()).kind === 'signed-in') redirect(returnTo);
  const error = params.error && Object.hasOwn(c.errors, params.error) ? c.errors[params.error as keyof typeof c.errors] : undefined;
  const codeStep = params.step === 'code';
  const auth0Enabled = auth0() !== null;

  // "Trust this device?", defaulting to no: sent with the code, or read by the passkey sign-in from its id.
  const trust = (id?: string) => (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {c.stay}
      <select id={id} name="trust" defaultValue="8h" className={inputClass}>
        {TRUST_CHOICES.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {c.trust[choice.value]}
          </option>
        ))}
      </select>
      <span className="text-xs font-normal text-muted-foreground">{c.stayHint}</span>
    </label>
  );

  return (
    <AuthFrame {...(brand ? { brand } : {})}>
      <Card className="w-full shadow-xl shadow-navy/10">
        <CardHeader>
          <CardTitle>{brand ? t.fill(c.titleOrganization, { name: brand.name }) : c.title}</CardTitle>
          <CardDescription>{c.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {params.ended === '1' && !codeStep ? (
            <p role="status" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
              {c.ended}
            </p>
          ) : null}
          {reauth && !codeStep ? (
            <p role="status" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
              {c.reauth}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
              {error}
            </p>
          ) : null}

          {codeStep ? (
            <form action={submitCode} className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                {c.codeSent}
              </p>
              {/* Codes go only to existing accounts (the page never reveals which): point newcomers to sign-up. */}
              <p className="text-sm text-muted-foreground">
                <Slots
                  text={c.noEmail}
                  slots={{
                    signUp: (
                      <a href="/signup" className="font-medium text-foreground underline underline-offset-4">
                        {c.signUpLink}
                      </a>
                    ),
                  }}
                />
              </p>
              {publicEnv().NEXT_PUBLIC_APP_ENV === 'local' ? (
                <p className="rounded-md border border-dashed border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
                  <Slots text={c.localDevelopment} slots={{ command: <code className="font-mono text-foreground">{LOGIN_CODE_COMMAND}</code> }} />
                </p>
              ) : null}
              <label className="flex flex-col gap-1 text-sm font-medium">
                {auth.codeLabel}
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
              {trust()}
              <input type="hidden" name="returnTo" value={returnTo} />
              {reauth ? <input type="hidden" name="reauth" value="1" /> : null}
              {brand ? <input type="hidden" name="brand" value={brand.slug} /> : null}
              <Button type="submit">{c.signIn}</Button>
              <a href={`${brand ? `/login/${brand.slug}` : '/login'}?${new URLSearchParams({ returnTo, ...(reauth ? { reauth: '1' } : {}) })}`} className="text-center text-sm underline">
                {c.differentAddress}
              </a>
            </form>
          ) : (
            <>
              {auth0Enabled ? (
                <>
                  <a
                    href={loginPath(returnTo)}
                    className="rounded-md border border-border px-4 py-2 text-center text-sm font-medium hover:bg-muted"
                  >
                    {c.sso}
                  </a>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="h-px flex-1 bg-border" />
                    {c.or}
                    <span className="h-px flex-1 bg-border" />
                  </div>
                </>
              ) : null}
              {/* Email first (T-213b item 17): "Trust this device?" comes after the code; a passkey keeps it folded under its button. */}
              <PasskeySignIn returnTo={returnTo} copy={c.passkey} trust={trust(TRUST_FIELD_ID)} />
              <form id="email-sign-in" action={requestCode} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-sm font-medium">
                  {c.email}
                  {/* `webauthn` lets the browser suggest a saved passkey right here (T-108). */}
                  <input name="email" type="email" autoComplete="email webauthn" required className={inputClass} />
                </label>
                <input type="hidden" name="returnTo" value={returnTo} />
                {reauth ? <input type="hidden" name="reauth" value="1" /> : null}
                {brand ? <input type="hidden" name="brand" value={brand.slug} /> : null}
                <Button type="submit">{c.emailMe}</Button>
              </form>
            </>
          )}
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        {c.newTo}{' '}
        <a href="/signup" className="font-medium text-indigo-ink underline">
          {c.createOrganization}
        </a>
      </p>
    </AuthFrame>
  );
}
