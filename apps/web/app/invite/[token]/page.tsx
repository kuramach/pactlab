import { Badge, Button, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import { publicEnv } from '../../../lib/env';
import { getI18n } from '../../../lib/i18n/server';
import { getSessionContext } from '../../../lib/session';
import { Slots } from '../../(app)/deals/_lib/slots';
import { AuthFrame } from '../../_components/auth-frame';
import { acceptInvitation, confirmInviteSignup, signOutForInvite, startInviteSignup } from './actions';

interface Preview {
  dealName: string;
  organizationName: string;
  email: string;
  side: 'BUYER' | 'SELLER' | 'ADVISOR' | 'BIDDER';
  role: string;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  expiresAt: string;
}

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm';

async function preview(token: string): Promise<Preview | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  try {
    const response = await fetch(new URL(`/v1/invitations/${token}`, publicEnv().NEXT_PUBLIC_API_ORIGIN), { cache: 'no-store' });
    return response.ok ? ((await response.json()) as Preview) : null;
  } catch {
    return null;
  }
}

/**
 * A pact invitation (T-094 B12). Shows whose pact, which side and role, for
 * which address; then sign in (existing account) or create an account with
 * the invited address, and accept. Joining a pact never joins the company.
 */
export default async function InvitePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ step?: string; error?: string }> }) {
  const { token } = await params;
  const t = await getI18n();
  const c = t.m.auth.invite;
  const query = await searchParams;
  const invite = await preview(token);
  const session = await getSessionContext();
  const signedIn = session.kind === 'signed-in';
  const signedInAs = session.kind === 'signed-in' ? session.email : null;
  // Signed in as someone else (batch 1): offer to switch instead of failing on accept.
  const otherAddress = signedIn && invite !== null && signedInAs !== null && signedInAs.toLowerCase() !== invite.email.toLowerCase();
  const error = query.error && Object.hasOwn(c.errors, query.error) ? c.errors[query.error as keyof typeof c.errors] : undefined;

  return (
    <AuthFrame>
      <Card className="w-full shadow-xl shadow-navy/10">
        {!invite ? (
          <CardHeader>
            <CardTitle>{c.notFoundTitle}</CardTitle>
            <CardDescription>{c.notFoundDescription}</CardDescription>
          </CardHeader>
        ) : (
          <>
            <CardHeader>
              <CardTitle>{t.fill(c.title, { deal: invite.dealName })}</CardTitle>
              <CardDescription>
                <Slots text={c.description} slots={{ organization: invite.organizationName, email: <strong>{invite.email}</strong>, side: c.side[invite.side] }} />
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{Object.hasOwn(c.role, invite.role) ? c.role[invite.role as keyof typeof c.role] : invite.role}</Badge>
                {invite.status !== 'PENDING' ? <Badge variant="danger">{c.status[invite.status]}</Badge> : null}
              </div>
              {error ? (
                <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2">
                  {error}
                </p>
              ) : null}
              {invite.status !== 'PENDING' ? (
                <p className="text-muted-foreground">{c.unusable}</p>
              ) : otherAddress ? (
                <div className="flex flex-col gap-3">
                  <p>
                    <Slots text={c.otherAddress} slots={{ signedInAs: <strong>{signedInAs}</strong>, email: <strong>{invite.email}</strong> }} />
                  </p>
                  <form action={signOutForInvite.bind(null, token)}>
                    <Button type="submit" className="w-full sm:w-auto">
                      {c.signOutContinue}
                    </Button>
                  </form>
                </div>
              ) : signedIn ? (
                <div className="flex flex-col gap-3">
                  {signedInAs ? <p className="text-muted-foreground">{t.fill(c.signedInAs, { email: signedInAs })}</p> : null}
                  <form action={acceptInvitation.bind(null, token)}>
                    <Button type="submit">{c.accept}</Button>
                  </form>
                </div>
              ) : query.step === 'code' ? (
                <form action={confirmInviteSignup.bind(null, token)} className="flex flex-col gap-3">
                  <p className="text-muted-foreground">{t.fill(c.codeSent, { email: invite.email })}</p>
                  <label className="flex flex-col gap-1 font-medium">
                    {t.m.auth.codeLabel}
                    <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required className={inputClass} />
                  </label>
                  <Button type="submit">{c.createAndJoin}</Button>
                </form>
              ) : (
                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <p className="font-semibold">{c.haveAccount}</p>
                    <p className="text-muted-foreground">{t.fill(c.signInWith, { email: invite.email })}</p>
                    <Link href={`/login?${new URLSearchParams({ returnTo: `/invite/${token}` })}`} className={buttonVariants({ variant: 'outline', className: 'mt-auto w-full' })}>
                      {c.signIn}
                    </Link>
                  </div>
                  <form action={startInviteSignup.bind(null, token, invite.email)} className="flex flex-col gap-2">
                    <p className="font-semibold">{c.newTo}</p>
                    <label className="flex flex-col gap-1">
                      {c.yourName}
                      <input name="displayName" required maxLength={120} autoComplete="name" className={inputClass} />
                    </label>
                    <label className="flex flex-col gap-1">
                      {c.yourCompany}
                      <input name="organizationName" required minLength={2} maxLength={120} autoComplete="organization" className={inputClass} />
                    </label>
                    <Button type="submit" className="mt-auto w-full">
                      {c.createAccount}
                    </Button>
                  </form>
                </div>
              )}
            </CardContent>
          </>
        )}
      </Card>
    </AuthFrame>
  );
}
