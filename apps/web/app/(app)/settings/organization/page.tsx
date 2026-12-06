import { Badge, buttonVariants, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, PageHeader, ProviderButton } from '@pactlab/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { getSessionContext } from '../../../../lib/session';
import { getI18n } from '../../../../lib/i18n/server';
import { apiGet } from '../../deals/_lib/api';
import type { PersonaOption } from '../../valuation/_lib/pricing';
import { PersonaCard } from '../../valuation/_lib/persona-card';
import { setDefaultPersona } from '../persona-actions';
import { connectDocuSign, disconnectDocuSign } from '../docusign-actions';
import { ApiAccessCard } from '../api-access-card';
import { BrandCard } from '../brand-card';
import { ChatAppsCard } from '../chat-apps-card';
import { DocumentSourcesCard } from '../document-sources-card';
import { IcCard } from '../ic-card';
import { LensDefaultsCard } from '../lenses-card';
import { SigningCard } from '../signing-card';
import { Row } from '../_lib/row';

// Per-organization data: never prerender.
export const dynamic = 'force-dynamic';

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
                  control={<input type="radio" name="persona" value={option.persona} defaultChecked={option.persona === (defaultPersona ?? effective)} className="mt-1 h-4 w-4 accent-foreground" aria-label={option.label} />}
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
            <span className="text-muted-foreground">{t.fill(c.since, { date: t.date(connected.connectedAt) })}</span>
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

/**
 * Settings → Your organization (T-213d): the organization itself, how it prices, appears, signs and connects, and
 * the administration pages. The cards are the ones the single Settings page carried, unchanged, with their rules.
 */
export default async function OrganizationSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const outcome = search['outcome'];
  const signingOutcome = search['signing'];
  const brandOutcome = search['brand'];
  const brandSince = search['since'];
  const session = await getSessionContext();
  const t = await getI18n();
  const c = t.m.appSettings.page;
  const crumbs = [{ href: '/', label: c.home }, { href: '/settings', label: c.title }, { label: c.organizationPage.title }];
  if (session.kind !== 'signed-in') {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader breadcrumbs={crumbs} title={c.organizationPage.title} />
        <EmptyState title={c.signInRequired} description={c.signInDescription} />
      </div>
    );
  }
  const organization = session.organization;
  const admin = session.permissions.has('ORG_ADMIN');
  const audit = session.permissions.has('AUDIT_READ');

  return (
    <div className="flex flex-col gap-6">
      <PageHeader breadcrumbs={crumbs} title={c.organizationPage.title} description={c.organizationPage.description} />

      <Card id="organization" section="organization">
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
                {organization.authMethod === 'AUTH0' ? <Badge variant="calculation">{c.organization.sso}</Badge> : <Badge>{c.organization.emailCode}</Badge>}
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

      {organization ? <DealStyleCard /> : null}

      {organization && !session.guest ? <BrandCard outcome={typeof brandOutcome === 'string' ? brandOutcome : undefined} since={typeof brandSince === 'string' ? brandSince : undefined} /> : null}

      {organization && !session.guest ? <IcCard search={search} /> : null}

      {organization && !session.guest ? <LensDefaultsCard failed={search['lenses'] === 'failed'} /> : null}

      {organization && !session.guest ? <SigningCard outcome={typeof signingOutcome === 'string' ? signingOutcome : undefined} /> : null}

      {organization ? <DocuSignCard /> : null}

      {organization && !session.guest ? <ChatAppsCard outcome={typeof outcome === 'string' && outcome.startsWith('chat-') ? outcome : undefined} canEdit={admin} /> : null}

      {organization && !session.guest ? <DocumentSourcesCard outcome={typeof outcome === 'string' && outcome.startsWith('document-source') ? outcome : undefined} /> : null}

      {organization?.authMethod === 'EMAIL_CODE' && admin ? <ApiAccessCard search={search} /> : null}

      {admin || audit ? (
        <Card id="administration" section="administration">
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
    </div>
  );
}
