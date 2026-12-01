import { AuthFrame } from '../_components/auth-frame';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
} from '@pactlab/ui';
import { redirect } from 'next/navigation';
import { organizationLoginPath, organizationStep, safeReturnTo } from '../../lib/auth-flow';
import { getI18n } from '../../lib/i18n/server';
import { getMe } from '../../lib/session';
import { signOut } from '../_actions/sign-out';
import { chooseGuestPact, chooseOrganization } from './actions';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

function SignOut({ label }: { label: string }) {
  return (
    <form action={signOut}>
      <Button variant="link" size="sm" type="submit">
        {label}
      </Button>
    </form>
  );
}

/**
 * After login the token may lack an organization. One Auth0 membership
 * re-authorizes silently; otherwise a picker (cookies for email-code
 * sessions can only be set from its server action). Tokens used for API
 * calls always carry an organization.
 */
export default async function SelectOrganizationPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string | string[] }>;
}) {
  const returnTo = safeReturnTo((await searchParams).returnTo);
  const t = await getI18n();
  const c = t.m.auth.selectOrganization;
  const signOutLabel = t.m.auth.signOut;
  const me = await getMe();
  if (me.kind !== 'ok') {
    return (
      <AuthFrame>
        <div className="flex flex-col items-center gap-4 text-center">
        <EmptyState
          title={me.kind === 'signed-out' ? c.noAccountTitle : c.wrongTitle}
          description={
            me.kind === 'signed-out' ? c.noAccountDescription : c.wrongDescription
          }
        />
        <SignOut label={signOutLabel} />
        </div>
      </AuthFrame>
    );
  }

  const step = organizationStep(me.data.organizations);
  if (step.kind === 'single' && step.organization.auth0OrganizationId) {
    redirect(organizationLoginPath(step.organization.auth0OrganizationId, returnTo));
  }
  const choices = step.kind === 'single' ? [step.organization] : step.kind === 'pick' ? step.organizations : [];
  const guestPacts = me.data.guestPacts ?? [];
  if (step.kind === 'none' && guestPacts.length === 0) {
    return (
      <AuthFrame>
        <div className="flex flex-col items-center gap-4 text-center">
        <EmptyState
          title={c.noMembershipTitle}
          description={c.noMembershipDescription}
        />
        <SignOut label={signOutLabel} />
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <Card className="w-full shadow-xl shadow-navy/10">
        <CardHeader>
          <CardTitle>{c.title}</CardTitle>
          <CardDescription>{t.fill(c.signedInAs, { name: me.data.user.displayName })}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {choices.map((organization) => (
            <form key={organization.id} action={chooseOrganization}>
              <input type="hidden" name="organizationId" value={organization.id} />
              <input type="hidden" name="returnTo" value={returnTo} />
              <Button type="submit" className="w-full justify-between">
                <span>{organization.name}</span>
                <span className="text-xs opacity-80">
                  {organization.role.replaceAll('_', ' ').toLowerCase()}
                </span>
              </Button>
            </form>
          ))}
          {guestPacts.length > 0 ? (
            <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
              <p className="text-sm font-semibold">{c.sharedPacts}</p>
              {guestPacts.map((pact) => (
                <form key={`${pact.organizationId}:${pact.dealId}`} action={chooseGuestPact}>
                  <input type="hidden" name="organizationId" value={pact.organizationId} />
                  <input type="hidden" name="dealId" value={pact.dealId} />
                  <Button type="submit" variant="outline" className="w-full justify-between">
                    <span>{pact.dealName}</span>
                    <span className="text-xs opacity-80">{pact.organizationName}</span>
                  </Button>
                </form>
              ))}
            </div>
          ) : null}
          <SignOut label={signOutLabel} />
        </CardContent>
      </Card>
    </AuthFrame>
  );
}
