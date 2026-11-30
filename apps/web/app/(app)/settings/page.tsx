import { Badge, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, PageHeader, Button, ProviderButton } from '@pactlab/ui';
import type { MyBugReportView } from '@pactlab/contracts';
import { ArrowRight, Bug, LogOut } from 'lucide-react';
import Link from 'next/link';
import { getSessionContext } from '../../../lib/session';
import { signOut } from '../../_actions/sign-out';
import { apiGet } from '../deals/_lib/api';
import { currentRelease, releaseLabel } from '../../../lib/release';
import { isOpen, statusBadge } from './bug-reports/_lib/status';
import { setDefaultPersona } from './persona-actions';
import { connectDocuSign, disconnectDocuSign } from './docusign-actions';
import { ChatAppsCard } from './chat-apps-card';
import { DocumentSourcesCard } from './document-sources-card';
import { SigningCard } from './signing-card';
import { DevicesCard } from './devices-card';
import { IcCard } from './ic-card';
import { BrandCard } from './brand-card';
import { PasskeysCard } from './passkeys-card';
import { guideHidden, hideGuide, showGuide } from '../_lib/guide-actions';
import { BillingCard } from './billing-card';
import { PartnerCodeCard } from './partner-code-card';
import { ConnectedAppsCard } from './connected-apps-card';
import { ApiAccessCard } from './api-access-card';
import { oauthOrigins } from '../../../lib/oauth-metadata';
import type { PersonaOption } from '../valuation/_lib/pricing';
import { PersonaCard } from '../valuation/_lib/persona-card';
import { LanguageCard } from './language-card';
import { deviceLocale, getI18n } from '../../../lib/i18n/server';
import type { I18n } from '../../../lib/i18n';
import { FeatureRequestsCard } from './feature-requests-card';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[12rem_1fr]">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

/**
 * The organization's deal-making style (T-105): the buyer persona new pacts
 * price under. Owners and admins change it; everyone sees it. Buyer-confidential.
 */
async function DealStyleCard() {
  const result = await apiGet<{ defaultPersona: string | null; effective: string; canEdit: boolean; options: PersonaOption[] }>('/v1/organization/persona');
  if (result.kind !== 'ok') return null;
  const c = (await getI18n()).m.appSettings.page.dealStyle;
  const { effective, canEdit, options, defaultPersona } = result.data;
  return (
    <Card id="deal-style" section="deal-style">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={setDefaultPersona} className="flex flex-col gap-3">
          <fieldset className="grid gap-3 md:grid-cols-3" disabled={!canEdit}>
            <legend className="sr-only">{c.title}</legend>
            {options.map((option) => (
              <label key={option.persona} className="cursor-pointer">
                <PersonaCard
                  option={option}
                  selected={option.persona === effective}
                  control={<input type="radio" name="persona" value={option.persona} defaultChecked={option.persona === (defaultPersona ?? effective)} className="mt-1 h-4 w-4 accent-navy" aria-label={option.label} />}
                />
              </label>
            ))}
          </fieldset>
          {canEdit ? (
            <div>
              <Button type="submit" size="sm">
                {c.save}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">{c.adminOnly}</p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * E-signature (T-107): the organization connects its own DocuSign account, and
 * agreed terms are sent for signature from it. Hidden where this deployment has
 * no DocuSign app registration; the pacts then sign off in Pactlab.
 */
async function DocuSignCard() {
  const result = await apiGet<{ available: boolean; connected: { accountName: string; connectedAt: string } | null; canEdit: boolean }>('/v1/organization/docusign');
  if (result.kind !== 'ok' || !result.data.available) return null;
  const t = await getI18n();
  const c = t.m.appSettings.page.docusign;
  const { connected, canEdit } = result.data;
  return (
    <Card id="docusign" section="signing">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3 text-sm">
        {connected ? (
          <>
            <Badge variant="reviewed">{t.fill(c.connected, { account: connected.accountName })}</Badge>
            <span className="text-muted-foreground">{t.fill(c.since, { date: connected.connectedAt.slice(0, 10) })}</span>
            {canEdit ? (
              <form action={disconnectDocuSign}>
                <Button type="submit" size="sm" variant="outline">
                  {c.disconnect}
                </Button>
              </form>
            ) : null}
          </>
        ) : canEdit ? (
          <form action={connectDocuSign}>
            <ProviderButton type="submit" size="sm" provider="docusign" action="connect" label={c.connect} locale={t.locale} />
          </form>
        ) : (
          <span className="text-muted-foreground">{c.notConnected}</span>
        )}
      </CardContent>
    </Card>
  );
}

/** Bugs submitted, near the top: open and closed counts and the latest three. */
async function BugsSubmittedCard() {
  const result = await apiGet<{ items: MyBugReportView[] }>('/v1/bug-reports/mine');
  const items = result.kind === 'ok' ? result.data.items : [];
  const t = await getI18n();
  const c = t.m.appSettings.page.bugs;
  const open = items.filter((bug) => isOpen(bug.status)).length;
  return (
    <Card section="bugs">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <CardTitle className="flex items-center gap-2">
            <Bug aria-hidden className="h-4 w-4" /> {c.title}
          </CardTitle>
          <CardDescription>
            {items.length === 0 ? c.none : t.fill(c.counts, { open, closed: items.length - open })}
          </CardDescription>
        </div>
        <Link href="/settings/bug-reports" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          {c.seeAll} <ArrowRight aria-hidden className="h-4 w-4" />
        </Link>
      </CardHeader>
      {items.length > 0 ? (
        <CardContent>
          <ul className="divide-y divide-border text-sm" aria-label={c.latest}>
            {items.slice(0, 3).map((bug) => (
              <li key={bug.id}>
                <Link href={`/settings/bug-reports/${bug.id}`} className="flex flex-wrap items-center gap-2 py-2 hover:underline">
                  <span className="font-mono text-xs text-muted-foreground">{bug.reference}</span>
                  <span className="font-medium">{bug.title}</span>
                  <Badge variant={statusBadge(bug.status)}>{(t.m.appSettings.bugReports.status as Record<string, string>)[bug.status] ?? bug.status}</Badge>
                  {bug.hasReply ? <span className="text-xs font-semibold text-indigo-ink">{c.replied}</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </CardContent>
      ) : null}
    </Card>
  );
}

/** Which release of Pactlab this is (T-100): the version tag and the build. */
async function AboutCard() {
  const release = await currentRelease();
  const c = (await getI18n()).m.appSettings.page.about;
  return (
    <Card section="about">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>
          {c.version} <span className="font-mono">{releaseLabel(release)}</span>
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

/** Your profile, the active organization and the administration pages you can open. */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const billingOutcome = (await searchParams)['billing'];
  const partnerOutcome = (await searchParams)['partner'];
  const signingOutcome = (await searchParams)['signing'];
  const outcome = (await searchParams)['outcome'];
  const brandOutcome = (await searchParams)['brand'];
  const brandSince = (await searchParams)['since'];
  const session = await getSessionContext();
  const t = await getI18n();
  const c = t.m.appSettings.page;
  const roleLabels: Record<string, string> = { ORG_OWNER: c.profile.owner, ORG_ADMIN: c.profile.admin, MEMBER: c.profile.member };
  const crumbs = [{ href: '/', label: c.home }, { label: c.title }];
  if (session.kind !== 'signed-in') {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader breadcrumbs={crumbs} title={c.title} />
        <EmptyState title={c.signInRequired} description={c.signInDescription} />
      </div>
    );
  }
  const organization = session.organization;
  const admin = session.permissions.has('ORG_ADMIN');
  const audit = session.permissions.has('AUDIT_READ');

  return (
    <div className="flex flex-col gap-6">
      <PageHeader breadcrumbs={crumbs} title={c.title} description={c.description} />

      <Card section="profile">
        <CardHeader>
          <CardTitle>{c.profile.title}</CardTitle>
          <CardDescription>{c.profile.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="divide-y divide-border">
            <Row label={c.profile.name}>{session.displayName}</Row>
            <Row label={c.profile.role}>{organization ? (roleLabels[organization.role] ?? organization.role) : '—'}</Row>
          </dl>
        </CardContent>
      </Card>

      <GuideCard hidden={await guideHidden()} t={t} />

      <Card id="profile">
        <CardHeader>
          <CardTitle>{c.yourProfile.title}</CardTitle>
          <CardDescription>{c.yourProfile.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/settings/profile" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {c.yourProfile.title} <ArrowRight aria-hidden className="h-4 w-4" />
          </Link>
        </CardContent>
      </Card>

      <Card id="notifications">
        <CardHeader>
          <CardTitle>{c.notifications.title}</CardTitle>
          <CardDescription>{c.notifications.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/settings/notifications" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
            {c.notifications.link} <ArrowRight aria-hidden className="h-4 w-4" />
          </Link>
        </CardContent>
      </Card>

      <LanguageCard
        t={t}
        outcome={typeof outcome === 'string' ? outcome : undefined}
        chosen={session.locale ?? (await deviceLocale())}
        organization={organization && !session.guest ? { name: organization.name, defaultLocale: organization.defaultLocale ?? null, canEdit: organization.role === 'ORG_OWNER' || organization.role === 'ORG_ADMIN' } : null}
      />
      {organization?.authMethod === 'EMAIL_CODE' ? <PasskeysCard /> : null}

      {organization?.authMethod === 'EMAIL_CODE' ? <DevicesCard /> : null}

      {organization?.authMethod === 'EMAIL_CODE' ? <ConnectedAppsCard mcpAddress={oauthOrigins().resource} /> : null}

      {organization?.authMethod === 'EMAIL_CODE' && admin ? <ApiAccessCard search={await searchParams} /> : null}

      {organization ? <BillingCard outcome={typeof billingOutcome === 'string' ? billingOutcome : undefined} /> : null}
      {organization ? <PartnerCodeCard outcome={typeof partnerOutcome === 'string' ? partnerOutcome : undefined} /> : null}

      <BugsSubmittedCard />
      <FeatureRequestsCard t={t} />

      {organization ? <DealStyleCard /> : null}

      {organization && !session.guest ? <BrandCard outcome={typeof brandOutcome === 'string' ? brandOutcome : undefined} since={typeof brandSince === 'string' ? brandSince : undefined} /> : null}

      {organization && !session.guest ? <IcCard search={await searchParams} /> : null}

      {organization && !session.guest ? <SigningCard outcome={typeof signingOutcome === 'string' ? signingOutcome : undefined} /> : null}

      {organization ? <DocuSignCard /> : null}

      {organization && !session.guest ? <ChatAppsCard outcome={typeof outcome === 'string' && outcome.startsWith('chat-') ? outcome : undefined} canEdit={admin} /> : null}

      {organization && !session.guest ? <DocumentSourcesCard outcome={typeof outcome === 'string' && outcome.startsWith('document-source') ? outcome : undefined} /> : null}

      <Card section="organization">
        <CardHeader>
          <CardTitle>{c.organization.title}</CardTitle>
          <CardDescription>{c.organization.description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {organization ? (
            <dl className="divide-y divide-border">
              <Row label={c.organization.name}>{organization.name}</Row>
              <Row label={c.organization.workspaceId}>
                <span className="font-mono text-xs">{organization.slug}</span>
              </Row>
              <Row label={c.organization.signInMethod}>
                {organization.authMethod === 'AUTH0' ? (
                  <Badge variant="calculation">{c.organization.sso}</Badge>
                ) : (
                  <Badge>{c.organization.emailCode}</Badge>
                )}
              </Row>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">{c.organization.none}</p>
          )}
          <div>
            <Link href="/select-organization" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {c.organization.switch}
            </Link>
          </div>
        </CardContent>
      </Card>

      {admin || audit ? (
        <Card section="administration">
          <CardHeader>
            <CardTitle>{c.administration.title}</CardTitle>
            <CardDescription>{c.administration.description}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col divide-y divide-border p-0">
            {[
              ...(audit ? [{ href: '/audit', title: c.administration.audit.title, body: c.administration.audit.body }] : []),
              ...(admin
                ? [
                    { href: '/settings/criticals', title: c.administration.criticals.title, body: c.administration.criticals.body },
                    { href: '/settings/ai-models', title: c.administration.aiModels.title, body: c.administration.aiModels.body },
                    { href: '/settings/controls', title: c.administration.controls.title, body: c.administration.controls.body },
                  ]
                : []),
            ].map((item) => (
              <Link key={item.href} href={item.href} className="group flex items-center justify-between gap-3 px-6 py-4 hover:bg-muted">
                <span className="flex flex-col">
                  <span className="text-sm font-medium group-hover:text-indigo-ink">{item.title}</span>
                  <span className="text-sm text-muted-foreground">{item.body}</span>
                </span>
                <ArrowRight aria-hidden className="h-4 w-4 text-muted-foreground" />
              </Link>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <AboutCard />

      <Card section="session">
        <CardHeader>
          <CardTitle>{c.session.title}</CardTitle>
          <CardDescription>
            {c.session.description} <Link href="/design-system" className="text-indigo-ink underline">{c.session.designSystem}</Link>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={signOut}>
            <Button type="submit" variant="outline" size="sm">
              <LogOut aria-hidden className="h-4 w-4" /> {c.session.signOut}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

/** The guided tour and "Why this matters" callouts on each pact (2026-11-13): on unless hidden here. */
function GuideCard({ hidden, t }: { hidden: boolean; t: I18n }) {
  const c = t.m.appSettings.page.guide;
  return (
    <Card id="guide" section="guide">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex items-center gap-3 text-sm">
        <span>{hidden ? c.hidden : c.shown}</span>
        <form action={hidden ? showGuide : hideGuide}>
          <Button type="submit" size="sm" variant="outline">
            {hidden ? c.show : c.hide}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
