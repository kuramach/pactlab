import type { BugReportSummaryView } from '@pactlab/contracts';
import { Badge, Card, CardContent, Button } from '@pactlab/ui';
import Link from 'next/link';
import { apiGet } from '../(app)/deals/_lib/api';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../_components/pager';
import type { Page } from '@pactlab/contracts';
import { ApiState } from '../(app)/deals/_lib/states';
import { DemoLinks, DemoShareForm } from './demo-share';
import { endDemoShare, resetDemoSlot } from './demo-actions';
import { AiModels } from './ai-models';
import { FeatureRequests } from './feature-requests';
import { Resellers } from './resellers';
import { Leads } from './leads';
import { DemoRequests } from './demo-requests';
import { HostingCost } from './hosting-cost';
import { Pricing } from './pricing';
import { fieldLabel } from './pricing-form';
import { compPact, createPromoCode, deactivatePromoCode, decideOrganization, resyncBilling, setMemberStatus, setOrganizationFlags, setOrganizationStatus, setOrganizationMcp } from './actions';
import { SourceStatusTable, type SourceStatus } from './source-status';
import { LineAllowanceNotice } from './line-allowance';
import { getI18n } from '../../lib/i18n/server';
import type { AdminBillingAccountView, LineAllowanceView, PromoCodeView } from '@pactlab/contracts';
import { COMPANY_TYPES, COMPANY_TYPE_LABELS } from '@pactlab/domain';

export const dynamic = 'force-dynamic';

const TABS = ['approvals', 'organizations', 'users', 'health', 'audit', 'bugs', 'requests', 'resellers', 'leads', 'promo', 'pricing', 'demos', 'cost', 'models'] as const;
type Tab = (typeof TABS)[number];

const OUTCOMES: Record<string, string> = {
  'ok-reseller-decided': 'Decision recorded; the applicant or reseller was told.',
  'ok-reseller-standing': 'Standing changed (audited).',
  'ok-reseller-reassigned': 'Customer reassigned; both resellers see it.',
  'ok-reseller-certification': 'Certification changed (audited; the reseller sees the reason).',
  'ok-reseller-published': 'Exam version published; certified resellers now need to re-certify.',
  'ok-reseller-video': 'Training video saved.',
  'reseller-invalid': 'Check the form and try again.',
  'reseller-forbidden': 'Only platform operators can do that.',
  'reseller-not-found': 'Not found, or already decided.',
  'ok-approve': 'Organization approved; its owners were emailed where a sender is configured.',
  'ok-reject': 'Organization rejected.',
  'ok-status': 'Organization status changed.',
  'ok-flags': 'Flags saved — they apply on the next request, no deploy needed.',
  'ok-mcp': 'MCP switched. Apps already connected stop or start working on their next request.',
  'ok-member': 'Membership changed.',
  'ok-promo': 'Promo code created.',
  'ok-promo-off': 'Promo code deactivated; it can no longer be redeemed.',
  'promo-taken': 'That code text is already used. Pick another.',
  'ok-comp': 'One free pact added to that organization (audited).',
  'ok-resync': 'Billing re-read from Stripe.',
  'ok-sources': 'Checked from this environment just now.',
  'ok-demo-ended': 'Share ended: its links and sessions stopped working. The demo is rebuilt within 15 minutes, then free again.',
  'ok-demo-reset': 'Queued: the demo is rebuilt within 15 minutes.',
  'ok-cost-refreshed': 'Read again from Cost Explorer.',
  'cost-refreshed-recently': 'Cost Explorer was read within the last hour (each read costs about a cent). Try again later.',
  'ok-cost-rate': 'Rate saved. Estimates use it from its date.',
  'ok-cost-rate-deleted': 'Rate deleted.',
  'cost-rate-invalid': 'Give the price as a number (e.g. 3 or 0.023), a date, and a model ID for Bedrock rates.',
  conflict: 'That demo is shared right now; end the share first.',
  forbidden: 'That action is refused (operators cannot deactivate themselves).',
  invalid: 'That request was not valid.',
  'ok-ai-added': 'Model added. Run its health check; it can serve once the check passes.',
  'ok-ai-evaluating': 'Health check started. It takes a few seconds; refresh to see the result.',
  'ok-ai-retired': 'Model retired. Organizations that used it fall back to their other models or the defaults.',
  'ok-ai-route': 'Platform default saved. It applies within a minute.',
  'ok-ai-org': 'Saved for this organization. It applies within a minute.',
  'ok-ai-terms': 'Data terms saved (audited). With both ticked, that provider’s models can be evaluated and serve.',
  'ai-model-exists': 'That model is already in the catalog.',
  'ai-bedrock-id-format': 'Claude model IDs on Bedrock write versions with dashes, e.g. us.anthropic.claude-opus-5-5 (not 5.5).',
  'ai-provider-not-available': 'This environment cannot call that provider yet.',
  'ai-not-evaluated': 'Only evaluated models can be chosen.',
  'ai-route-not-allowed': 'A role’s model must be one of the organization’s allowed models.',
  'ai-model-in-use': 'That model is a platform default. Choose another default first.',
  'ai-evaluation-not-started': 'The evaluation did not start: one is already running, or the provider’s data terms are not recorded yet.',
  'ai-ai-off': 'AI is off in this environment.',
  'ok-pricing-drafted': 'Draft started. Nothing prices a quote until it is published.',
  'ok-pricing-saved': 'Draft saved.',
  'ok-pricing-previewed': 'Draft saved. The preview below compares it with the live version.',
  'ok-pricing-discarded': 'Draft discarded.',
  'ok-pricing-published': 'Published. Fresh quotes use it from its effective time; quotes already made keep their price.',
  'ok-pricing-promo': 'Promo code created.',
  'ok-pricing-promo-paused': 'Promo code paused. Pacts already bought keep their discount.',
  'ok-pricing-promo-active': 'Promo code resumed.',
  'ok-pricing-promo-expired': 'Promo code expired. Pacts already bought keep their discount.',
  'pricing-draft-exists': 'This market already has an open draft. Edit or discard it first.',
  'pricing-version-published': 'A published version never changes. Start a draft from it instead.',
  'pricing-backdated': 'The effective time must be now or later: nothing is backdated.',
  'pricing-invalid-book': 'The book has a problem: bands must ascend, and only the last may be open-ended.',
  'pricing-same-market': 'Copy a version of the same market instead of converting it.',
  'pricing-promo-code-taken': 'That code text is already used. Pick another.',
  'pricing-promo-in-use': 'That code has been used, so its effect, markets and scope can no longer change.',
};

interface Pending { slug: string; name: string; ssoRequested: boolean; createdAt: string; owners: string }
interface Org { id: string; slug: string; name: string; status: string; owners: string; members: number; deals: { pre: number; diligence: number; post: number }; aiTokens: { input: number; output: number }; flags: { pilotMode: boolean; liveConnectors: boolean } }
interface User { userId: string; displayName: string; email: string | null; organizationId: string; organizationName: string; role: string; status: string; platformOperator: boolean }
interface Connection { organizationName: string; provider: string; displayName: string; connectionStatus: string; lastRunStatus: string | null; lastRunAt: string | null; lastError: string | null }
interface AuditRow { occurredAt: string; organizationName: string; actorName: string | null; action: string; targetType: string; targetId: string | null }

type Search = Record<string, string | string[] | undefined>;
const PROMO_FIELDS: Record<string, string> = { code: 'the code', description: 'the description', percent: 'the percent', amount: 'the amount', pilotFlat: 'the pilot price', currency: 'the currency', markets: 'the markets', validUntil: 'the window', maxRedemptions: 'the cap', maxPerOrganization: 'the uses per organization' };
/** The field a pricing form got wrong, named from a fixed list (the URL never supplies the words). */
function checkField(value: string | string[] | undefined): string {
  const name = typeof value === 'string' && /^[A-Za-z0-9.]{1,60}$/.test(value) ? value : '';
  if (name === 'effectiveFrom') return 'Check the effective time: a date and time in UTC, or blank for now.';
  if (name.startsWith('promo.')) return `Check ${PROMO_FIELDS[name.slice(6)] ?? 'the promo code'}, then create it again.`;
  const label = name ? fieldLabel(name) : '';
  return `Not saved: check ${label && label !== name ? label : 'the book'}.`;
}
const cell = 'px-3 py-2 align-top';
/** The console's list query: the tab's filters plus the page position (T-126). */
const listQuery = (search: Search, filters: Record<string, string | undefined>) => {
  const query = new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1])));
  const position = pageApiQuery(readPage(search));
  return [query.toString(), position].filter(Boolean).join('&');
};
/** The pager under a console table. */
function ConsolePager({ label, page, search }: { label: string; page: Page<unknown>; search: Search }) {
  return <Pager label={label} base="/admin" links={pagerLinks({ ...page, itemCount: page.items.length }, readPage(search), keepParams(search))} />;
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const t = await getI18n();
  const c = t.m.admin.home;
  const tab = (TABS.find((key) => key === search['tab']) ?? 'approvals') as Tab;
  const outcome = typeof search['outcome'] === 'string' ? (search['outcome'] === 'pricing-check' ? checkField(search['field']) : (OUTCOMES[search['outcome']] ?? (search['outcome'].startsWith('pricing-') ? c.pricingRefused : undefined))) : undefined;
  const q = typeof search['q'] === 'string' ? search['q'].trim() : '';

  return (
    <>
      <nav aria-label={c.consoleSections} className="flex flex-wrap gap-2">
        {TABS.map((key) => (
          <Link key={key} href={`/admin?tab=${key}`} aria-current={key === tab ? 'page' : undefined} className={`rounded-full border px-3 py-1 text-sm ${key === tab ? 'border-indigo-ink bg-muted font-semibold' : 'border-border text-muted-foreground'}`}>
            {c.tabs[key]}
          </Link>
        ))}
      </nav>
      {outcome ? <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{outcome}</p> : null}
      <p className="text-xs text-muted-foreground">{c.metadataOnly}</p>
      {tab === 'approvals' ? <Approvals /> : null}
      {tab === 'organizations' ? <Organizations search={search} q={q} /> : null}
      {tab === 'users' ? <Users q={q} search={search} /> : null}
      {tab === 'health' ? <Health search={search} /> : null}
      {tab === 'audit' ? <Audit action={typeof search['action'] === 'string' ? search['action'] : ''} search={search} /> : null}
      {tab === 'promo' ? <PromoCodes search={search} /> : null}
      {tab === 'pricing' ? <Pricing search={search} t={t} /> : null}
      {tab === 'demos' ? <Demos /> : null}
      {tab === 'cost' ? (
        <HostingCost
          preset={typeof search['period'] === 'string' ? search['period'] : 'this-month'}
          from={typeof search['from'] === 'string' ? search['from'] : ''}
          to={typeof search['to'] === 'string' ? search['to'] : ''}
          environment={typeof search['env'] === 'string' && /^[a-z0-9-]{1,100}$/.test(search['env']) ? search['env'] : ''}
          search={search}
        />
      ) : null}
      {tab === 'models' ? (
        <AiModels
          organizationId={typeof search['aiorg'] === 'string' && /^[0-9a-f-]{36}$/i.test(search['aiorg']) ? search['aiorg'] : ''}
          organizationQuery={typeof search['aiq'] === 'string' ? search['aiq'].trim().slice(0, 120) : ''}
        />
      ) : null}
      {tab === 'resellers' ? <Resellers search={search} /> : null}
      {tab === 'leads' ? (
        <div className="flex flex-col gap-4">
          <Leads />
          <DemoRequests search={search} />
        </div>
      ) : null}
      {tab === 'requests' ? <FeatureRequests status={typeof search['status'] === 'string' ? search['status'] : ''} q={q} search={search} /> : null}
      {tab === 'bugs' ? <Bugs status={typeof search['status'] === 'string' ? search['status'] : ''} severity={typeof search['severity'] === 'string' ? search['severity'] : ''} search={search} /> : null}
    </>
  );
}

async function Approvals() {
  const t = await getI18n();
  const c = t.m.admin.home;
  const result = await apiGet<{ items: Pending[] }>('/v1/admin/approvals');
  if (result.kind !== 'ok') return <ApiState result={result} />;
  if (result.data.items.length === 0) return <p className="text-sm">{c.approvals.none}</p>;
  return (
    <Card section="admin-approvals">
      <CardContent className="p-0">
        <table className="w-full text-left text-sm" aria-label={c.approvals.title}>
          <thead className="text-xs uppercase text-muted-foreground"><tr><th className={cell}>{c.organization}</th><th className={cell}>{c.approvals.owner}</th><th className={cell}>{c.approvals.signedUp}</th><th className={cell}>{c.approvals.decision}</th></tr></thead>
          <tbody className="divide-y divide-border">
            {result.data.items.map((org) => (
              <tr key={org.slug}>
                <td className={cell}>
                  <span className="font-semibold">{org.name}</span> <span className="text-xs text-muted-foreground">{org.slug}</span>
                  {org.ssoRequested ? <Badge className="ml-2">{c.approvals.sso}</Badge> : null}
                </td>
                <td className={cell}>{org.owners || '—'}</td>
                <td className={cell}>{org.createdAt.slice(0, 10)}</td>
                <td className={cell}>
                  <form action={decideOrganization.bind(null, org.slug)} className="flex gap-2">
                    <Button size="sm" type="submit" name="decision" value="approve">{c.approvals.approve}</Button>
                    <Button variant="outline" size="sm" type="submit" name="decision" value="reject">{c.approvals.reject}</Button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

async function Organizations({ search, q }: { search: Search; q: string }) {
  const t = await getI18n();
  const c = t.m.admin.home;
  const result = await apiGet<Page<Org & { mcpEnabled: boolean }>>(`/v1/admin/organizations?${listQuery(search, { q })}`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  // MCP per organization (T-084), off until switched on here.
  const mcpOn = new Set(result.data.items.filter((item) => item.mcpEnabled).map((item) => item.id));
  // Billing for this page's organizations (T-087), from the Stripe mirror.
  const ids = result.data.items.map((org) => org.id);
  const billingRows = ids.length > 0 ? await apiGet<{ items: AdminBillingAccountView[] }>(`/v1/admin/billing?organizationIds=${ids.join(',')}`) : null;
  const billingOf = new Map(billingRows?.kind === 'ok' ? billingRows.data.items.map((row) => [row.organizationId, row]) : []);
  return (
    <div className="flex flex-col gap-3">
    <form method="get" className="flex gap-2 text-sm">
      <input type="hidden" name="tab" value="organizations" />
      <input name="q" defaultValue={q} placeholder={c.orgs.searchPlaceholder} className="w-72 rounded-md border border-border px-3 py-1.5" />
      <Button variant="outline" size="sm" type="submit">{c.search}</Button>
    </form>
    <Card section="admin-organizations">
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm" aria-label={c.orgs.title}>
          <thead className="text-xs uppercase text-muted-foreground"><tr><th className={cell}>{c.organization}</th><th className={cell}>{c.status}</th><th className={cell}>{c.orgs.members}</th><th className={cell}>{c.orgs.deals}</th><th className={cell}>{c.orgs.aiTokens}</th><th className={cell}>{c.orgs.flags}</th><th className={cell}></th></tr></thead>
          <tbody className="divide-y divide-border">
            {result.data.items.map((org) => (
              <tr key={org.id}>
                <td className={cell}><span className="font-semibold">{org.name}</span><span className="block text-xs text-muted-foreground">{org.owners || c.orgs.noOwner}</span></td>
                <td className={cell}><Badge variant={org.status === 'ACTIVE' ? 'calculation' : org.status === 'SUSPENDED' ? 'danger' : 'draft'}>{org.status.toLowerCase()}</Badge></td>
                <td className={cell}>{org.members}</td>
                <td className={cell}>{org.deals.pre} · {org.deals.diligence} · {org.deals.post}</td>
                <td className={cell} data-numeric>{t.number(org.aiTokens.input + org.aiTokens.output)}</td>
                <td className={cell}>
                  <form action={setOrganizationFlags.bind(null, org.id)} className="flex flex-col gap-1" aria-label={t.fill(c.orgs.flagsFor, { name: org.name })}>
                    <label className="flex items-center gap-1"><input type="checkbox" name="pilotMode" defaultChecked={org.flags.pilotMode} /> {c.orgs.pilotMode}</label>
                    <label className="flex items-center gap-1"><input type="checkbox" name="liveConnectors" defaultChecked={org.flags.liveConnectors} /> {c.orgs.liveConnectors}</label>
                    <Button variant="outline" size="sm" className="self-start" type="submit">{c.orgs.saveFlags}</Button>
                  </form>
                  <form action={setOrganizationMcp.bind(null, org.id, !mcpOn.has(org.id))} className="mt-2 flex items-center gap-2" aria-label={t.fill(c.orgs.mcpFor, { name: org.name })}>
                    <Badge variant={mcpOn.has(org.id) ? 'calculation' : 'draft'}>{mcpOn.has(org.id) ? c.orgs.mcpOn : c.orgs.mcpOff}</Badge>
                    <Button variant="ghost" size="sm" type="submit">{mcpOn.has(org.id) ? c.orgs.turnOff : c.orgs.turnOn}</Button>
                  </form>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" aria-label={t.fill(c.orgs.billingFor, { name: org.name })}>
                    <Badge variant={billingOf.get(org.id)?.status === 'ACTIVE' ? 'calculation' : billingOf.get(org.id)?.status === 'PAST_DUE' ? 'danger' : 'draft'}>
                      {billingOf.get(org.id)?.planKey ?? c.orgs.perPact} · {(billingOf.get(org.id)?.status ?? 'NONE').toLowerCase()}
                    </Badge>
                    <span className="text-muted-foreground">{t.fill(c.orgs.prepaid, { count: billingOf.get(org.id)?.openCredits ?? 0 })}</span>
                    <form action={compPact.bind(null, org.id)}><Button variant="ghost" size="sm" type="submit">{c.orgs.compPact}</Button></form>
                    {billingOf.get(org.id)?.status !== 'NONE' && billingOf.get(org.id) ? <form action={resyncBilling.bind(null, org.id)}><Button variant="ghost" size="sm" type="submit">{c.orgs.resync}</Button></form> : null}
                  </div>
                </td>
                <td className={cell}>
                  {org.status !== 'PENDING_APPROVAL' ? (
                    <form action={setOrganizationStatus.bind(null, org.id)}>
                      <Button variant="outline" size="sm" type="submit" name="status" value={org.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'}>
                        {org.status === 'ACTIVE' ? c.orgs.suspend : c.reactivate}
                      </Button>
                    </form>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <ConsolePager label={c.orgs.pages} page={result.data} search={search} />
      </CardContent>
    </Card>
    </div>
  );
}

async function Users({ q, search }: { q: string; search: Search }) {
  const t = await getI18n();
  const c = t.m.admin.home;
  const result = await apiGet<Page<User & { membershipId: string }>>(`/v1/admin/users?${listQuery(search, { q })}`);
  return (
    <div className="flex flex-col gap-3">
      <form method="get" className="flex gap-2 text-sm">
        <input type="hidden" name="tab" value="users" />
        <input name="q" defaultValue={q} placeholder={c.users.searchPlaceholder} className="w-72 rounded-md border border-border px-3 py-1.5" />
        <Button variant="outline" size="sm" type="submit">{c.search}</Button>
      </form>
      {result.kind !== 'ok' ? (
        <ApiState result={result} />
      ) : (
        <Card section="admin-users">
          <CardContent className="p-0">
            <table className="w-full text-left text-sm" aria-label={c.users.title}>
              <thead className="text-xs uppercase text-muted-foreground"><tr><th className={cell}>{c.users.person}</th><th className={cell}>{c.organization}</th><th className={cell}>{c.users.role}</th><th className={cell}>{c.status}</th><th className={cell}></th></tr></thead>
              <tbody className="divide-y divide-border">
                {result.data.items.map((user) => (
                  <tr key={user.membershipId}>
                    <td className={cell}>{user.displayName}{user.platformOperator ? <Badge className="ml-2">{c.users.operator}</Badge> : null}<span className="block text-xs text-muted-foreground">{user.email ?? c.users.ssoUser}</span></td>
                    <td className={cell}>{user.organizationName}</td>
                    <td className={cell}>{user.role.toLowerCase().replaceAll('_', ' ')}</td>
                    <td className={cell}>{user.status.toLowerCase()}</td>
                    <td className={cell}>
                      <form action={setMemberStatus.bind(null, user.organizationId, user.userId)}>
                        <Button variant="outline" size="sm" type="submit" name="status" value={user.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'}>
                          {user.status === 'ACTIVE' ? c.users.deactivate : c.reactivate}
                        </Button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ConsolePager label={c.users.pages} page={result.data} search={search} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

async function Health({ search }: { search: Search }) {
  const [usage, connections, mail, sources, line, t] = await Promise.all([
    apiGet<{ organizations: number; aiTokens: { input: number; output: number } }>('/v1/admin/usage'),
    apiGet<Page<Connection>>(`/v1/admin/connections?${listQuery(search, {})}`),
    apiGet<{ days: number; counts: Record<'DELIVERY' | 'BOUNCE' | 'COMPLAINT' | 'REJECT' | 'RENDERING_FAILURE', number>; suppressed: number }>('/v1/admin/email-health'),
    apiGet<{ items: SourceStatus[] }>('/v1/admin/source-status'),
    apiGet<LineAllowanceView>('/v1/admin/line-allowance'),
    getI18n(),
  ]);
  if (usage.kind !== 'ok') return <ApiState result={usage} />;
  const tokens = usage.data.aiTokens;
  const c = t.m.admin.home;
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid gap-3 sm:grid-cols-3" data-numeric>
        <div className="rounded-xl bg-mist p-3"><dt className="text-xs uppercase text-slate-text">{c.health.organizations}</dt><dd className="text-xl font-bold">{t.number(usage.data.organizations)}</dd></div>
        <div className="rounded-xl bg-mist p-3"><dt className="text-xs uppercase text-slate-text">{c.health.aiInput}</dt><dd className="text-xl font-bold">{t.number(tokens.input)}</dd></div>
        <div className="rounded-xl bg-mist p-3"><dt className="text-xs uppercase text-slate-text">{c.health.aiOutput}</dt><dd className="text-xl font-bold">{t.number(tokens.output)}</dd></div>
      </dl>
      <p className="text-xs text-muted-foreground">{c.health.costNote}</p>
      {/* Email health (T-109): SES events from this environment's configuration set; counts only, no addresses. */}
      {mail.kind === 'ok' ? (
        <p className="text-sm" aria-label={c.health.emailHealth} data-numeric>
          <span className="font-semibold">{t.fill(c.health.emailLast, { days: mail.data.days })}</span>{' '}
          {t.fill(c.health.emailCounts, {
            delivered: t.number(mail.data.counts.DELIVERY),
            bounced: t.number(mail.data.counts.BOUNCE),
            complaints: t.number(mail.data.counts.COMPLAINT),
            rejected: t.number(mail.data.counts.REJECT + mail.data.counts.RENDERING_FAILURE),
            suppressed: t.number(mail.data.suppressed),
          })}
        </p>
      ) : null}
      {/* LINE's monthly allowance (T-182): "LINE monthly allowance reached" once it is used up. */}
      {line.kind === 'ok' ? <LineAllowanceNotice t={t} status={line.data} /> : null}
      {sources.kind === 'ok' ? <SourceStatusTable items={sources.data.items} t={t} /> : <ApiState result={sources} />}
      {connections.kind !== 'ok' ? (
        <ApiState result={connections} />
      ) : (
        <Card section="admin-health">
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm" aria-label={c.health.connectorHealth}>
              <thead className="text-xs uppercase text-muted-foreground"><tr><th className={cell}>{c.organization}</th><th className={cell}>{c.health.connection}</th><th className={cell}>{c.health.lastSync}</th><th className={cell}>{c.health.lastError}</th></tr></thead>
              <tbody className="divide-y divide-border">
                {connections.data.items.map((connection, index) => (
                  <tr key={index}>
                    <td className={cell}>{connection.organizationName}</td>
                    <td className={cell}>{connection.displayName} <span className="text-xs text-muted-foreground">{connection.provider} · {connection.connectionStatus.toLowerCase()}</span></td>
                    <td className={cell}>{connection.lastRunStatus ? `${connection.lastRunStatus.toLowerCase()} · ${connection.lastRunAt?.slice(0, 16).replace('T', ' ') ?? ''}` : c.health.never}</td>
                    <td className={cell}>{connection.lastError ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ConsolePager label={c.health.pages} page={connections.data} search={search} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}

async function Audit({ action, search }: { action: string; search: Search }) {
  const t = await getI18n();
  const c = t.m.admin.home;
  const result = await apiGet<Page<AuditRow>>(`/v1/admin/audit?${listQuery(search, { action })}`);
  return (
    <div className="flex flex-col gap-3">
      <form method="get" className="flex gap-2 text-sm">
        <input type="hidden" name="tab" value="audit" />
        <select name="action" defaultValue={action} className="rounded-md border border-border px-2 py-1.5">
          <option value="">{c.audit.all}</option>
          <option value="org.">{c.audit.organizations}</option>
          <option value="member.">{c.audit.members}</option>
          <option value="bug.">{c.audit.bugs}</option>
          <option value="operator.">{c.audit.operators}</option>
          <option value="demo.">{c.audit.demos}</option>
        </select>
        <Button variant="outline" size="sm" type="submit">{c.filter}</Button>
      </form>
      {result.kind !== 'ok' ? (
        <ApiState result={result} />
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border text-sm" aria-label={c.audit.events}>
          {result.data.items.map((event, index) => (
            <li key={index} className="flex flex-wrap gap-3 px-3 py-2">
              <span className="font-mono text-xs text-muted-foreground">{event.occurredAt.slice(0, 19).replace('T', ' ')}</span>
              <span className="font-semibold">{event.action}</span>
              <span>{event.organizationName}</span>
              <span className="text-muted-foreground">{t.fill(c.audit.by, { name: event.actorName ?? c.audit.system })}</span>
            </li>
          ))}
        </ul>
      )}
      {result.kind === 'ok' ? <ConsolePager label={c.audit.pages} page={result.data} search={search} /> : null}
    </div>
  );
}

async function Bugs({ status, severity, search }: { status: string; severity: string; search: Search }) {
  const t = await getI18n();
  const c = t.m.admin.home;
  // Filtered and paged in the database (T-126).
  const result = await apiGet<Page<BugReportSummaryView>>(`/v1/admin/bugs?${listQuery(search, { status, severity })}`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const items = result.data.items;
  return (
    <div className="flex flex-col gap-3">
      <form method="get" className="flex gap-2 text-sm">
        <input type="hidden" name="tab" value="bugs" />
        <select name="status" defaultValue={status} className="rounded-md border border-border px-2 py-1.5">
          <option value="">{c.bugs.anyStatus}</option>
          {['NEW', 'TRIAGED', 'IN_PROGRESS', 'RESOLVED', 'WONT_FIX'].map((value) => <option key={value} value={value}>{value.toLowerCase().replace('_', ' ')}</option>)}
        </select>
        <select name="severity" defaultValue={severity} className="rounded-md border border-border px-2 py-1.5">
          <option value="">{c.bugs.anySeverity}</option>
          {['BLOCKER', 'HIGH', 'MEDIUM', 'LOW'].map((value) => <option key={value} value={value}>{value.toLowerCase()}</option>)}
        </select>
        <Button variant="outline" size="sm" type="submit">{c.filter}</Button>
      </form>
      <Card section="admin-bugs">
        <CardContent className="p-0">
          <table className="w-full text-left text-sm" aria-label={c.bugs.inbox}>
            <thead className="text-xs uppercase text-muted-foreground"><tr><th className={cell}>{c.bugs.reference}</th><th className={cell}>{c.bugs.title}</th><th className={cell}>{c.bugs.severity}</th><th className={cell}>{c.status}</th><th className={cell}>{c.bugs.seen}</th><th className={cell}>{c.organization}</th></tr></thead>
            <tbody className="divide-y divide-border">
              {items.map((bug) => (
                <tr key={bug.id}>
                  <td className={`${cell} font-mono text-xs`}><Link href={`/admin/bugs/${bug.id}`} className="text-indigo-ink underline">{bug.reference}</Link></td>
                  <td className={cell}>{bug.title}<span className="block text-xs text-muted-foreground">{bug.trigger.toLowerCase().replaceAll('_', ' ')}{bug.hasScreenshot ? ` · ${c.bugs.screenshot}` : ''}</span></td>
                  <td className={cell}><Badge variant={bug.severity === 'BLOCKER' || bug.severity === 'HIGH' ? 'danger' : 'neutral'}>{bug.severity.toLowerCase()}</Badge></td>
                  <td className={cell}>{bug.status.toLowerCase().replace('_', ' ')}</td>
                  <td className={cell}>{bug.occurrences}× · {bug.lastSeenAt.slice(0, 10)}</td>
                  <td className={cell}>{bug.organizationName}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ConsolePager label={c.bugs.pages} page={result.data} search={search} />
        </CardContent>
      </Card>
    </div>
  );
}

const field = 'rounded-md border border-border bg-background px-2 py-1 text-sm';
const PLAN_KEYS = ['PACT', 'TEAM_ANNUAL', 'TEAM_MONTHLY', 'VENTURE_MONTHLY', 'VENTURE_ANNUAL', 'VENTURE_ROUND'] as const;

/** Promo codes (T-087): free pacts (optionally for some packs) or a discount mirrored to Stripe. */
async function PromoCodes({ search }: { search: Search }) {
  const t = await getI18n();
  const c = t.m.admin.home;
  const result = await apiGet<Page<PromoCodeView>>(`/v1/admin/promo-codes?${listQuery(search, {})}`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  return (
    <div className="flex flex-col gap-4">
      <Card section="admin-promo-codes">
        <CardContent className="p-4">
          <form action={createPromoCode} className="grid gap-3 text-sm sm:grid-cols-2" aria-label={c.promo.create}>
            <label className="flex flex-col gap-1 font-medium">{c.promo.code}<input name="code" required pattern="[A-Za-z0-9-]{4,40}" placeholder={c.promo.codePlaceholder} className={`${field} uppercase`} /></label>
            <label className="flex flex-col gap-1 font-medium">{c.promo.description}<input name="description" required maxLength={200} placeholder={c.promo.descriptionPlaceholder} className={field} /></label>
            <fieldset className="flex flex-col gap-2 rounded-md border border-border p-3">
              <legend className="px-1 font-medium">{c.promo.freePacts}</legend>
              <label className="flex items-center gap-2"><input type="radio" name="kind" value="FREE_PACTS" defaultChecked /> {c.promo.giveFree}</label>
              <label className="flex items-center gap-2">{c.promo.howMany} <input name="freePacts" type="number" min={1} max={100} defaultValue={1} className={`${field} w-20`} /></label>
              <span className="text-xs text-muted-foreground">{c.promo.onlyPacks}</span>
              <div className="grid grid-cols-2 gap-1 text-xs">
                {COMPANY_TYPES.filter((type) => type !== 'OTHER').map((type) => (
                  <label key={type} className="flex items-center gap-1"><input type="checkbox" name="packs" value={type} /> {COMPANY_TYPE_LABELS[type]}</label>
                ))}
              </div>
            </fieldset>
            <fieldset className="flex flex-col gap-2 rounded-md border border-border p-3">
              <legend className="px-1 font-medium">{c.promo.discount}</legend>
              <label className="flex items-center gap-2"><input type="radio" name="kind" value="DISCOUNT" /> {c.promo.giveDiscount}</label>
              <div className="flex flex-wrap gap-2">
                <label className="flex items-center gap-1">{c.promo.percentOff} <input name="percentOff" inputMode="decimal" className={`${field} w-20`} /></label>
                <label className="flex items-center gap-1">{c.promo.amountOff} <input name="amountOff" inputMode="decimal" className={`${field} w-24`} /></label>
              </div>
              <label className="flex items-center gap-2">{c.promo.for}
                <select name="duration" defaultValue="ONCE" className={field}><option value="ONCE">{c.promo.once}</option><option value="REPEATING">{c.promo.repeating}</option><option value="FOREVER">{c.promo.forever}</option></select>
                <input name="durationMonths" type="number" min={1} max={36} placeholder={c.promo.months} className={`${field} w-20`} />
              </label>
              <span className="text-xs text-muted-foreground">{c.promo.onlyPlans}</span>
              <div className="grid grid-cols-2 gap-1 text-xs">
                {PLAN_KEYS.map((key) => <label key={key} className="flex items-center gap-1"><input type="checkbox" name="planKeys" value={key} /> {c.promo.plans[key]}</label>)}
              </div>
            </fieldset>
            <label className="flex flex-col gap-1 font-medium">{c.promo.validFrom}<input name="validFrom" type="date" className={field} /></label>
            <label className="flex flex-col gap-1 font-medium">{c.promo.validUntil}<input name="validUntil" type="date" className={field} /></label>
            <label className="flex flex-col gap-1 font-medium">{c.promo.mostRedemptions}<input name="maxRedemptions" type="number" min={1} className={field} /></label>
            <label className="flex items-center gap-2 self-end"><input type="checkbox" name="skipsApproval" defaultChecked /> {c.promo.skipsApprovalLabel}</label>
            <div className="sm:col-span-2"><Button type="submit">{c.promo.createButton}</Button></div>
          </form>
        </CardContent>
      </Card>
      <Card section="admin-promo-codes">
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm" aria-label={c.promo.title}>
            <thead className="text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-2">{c.promo.code}</th><th className="px-3 py-2">{c.promo.gives}</th><th className="px-3 py-2">{c.promo.valid}</th><th className="px-3 py-2">{c.promo.used}</th><th className="px-3 py-2">{c.promo.signUp}</th><th className="px-3 py-2"></th></tr></thead>
            <tbody className="divide-y divide-border">
              {result.data.items.length === 0 ? <tr><td colSpan={6} className="px-3 py-4 text-muted-foreground">{c.promo.none}</td></tr> : null}
              {result.data.items.map((code) => (
                <tr key={code.id}>
                  <td className="px-3 py-2"><span className="font-mono font-semibold">{code.code}</span><span className="block text-xs text-muted-foreground">{code.description}</span></td>
                  <td className="px-3 py-2">{code.summary}{code.kind === 'DISCOUNT' && !code.stripeLinked ? <span className="block text-xs text-red-700">{c.promo.notLinked}</span> : null}</td>
                  <td className="px-3 py-2 text-xs">{code.validFrom.slice(0, 10)} → {code.validUntil ? code.validUntil.slice(0, 10) : c.promo.noEnd}</td>
                  <td className="px-3 py-2">{code.redemptions}{code.maxRedemptions ? ` / ${code.maxRedemptions}` : ''}</td>
                  <td className="px-3 py-2 text-xs">{code.skipsApproval ? c.promo.skipsApproval : c.promo.needsApproval}</td>
                  <td className="px-3 py-2">
                    {code.active ? (
                      <form action={deactivatePromoCode.bind(null, code.id)}><Button variant="ghost" size="sm" type="submit">{c.users.deactivate}</Button></form>
                    ) : <Badge variant="draft">{c.promo.inactive}</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ConsolePager label={c.promo.pages} page={result.data} search={search} />
        </CardContent>
      </Card>
    </div>
  );
}


interface DemoSlot {
  organizationId: string;
  slot: number;
  organizationName: string;
  status: 'AVAILABLE' | 'SHARED' | 'RESETTING';
  resetAt: string | null;
  lastError: string | null;
  share: { id: string; sharedWith: string; startsAt: string; endsAt: string; lastUsedAt: string | null } | null;
}
const when = (iso: string | null) => (iso ? new Date(iso).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '—');

/** Shared demos (T-113): five demo organizations lent out through magic links, rebuilt when a share ends. */
async function Demos() {
  const t = await getI18n();
  const c = t.m.admin.home.demos;
  const result = await apiGet<{ items: DemoSlot[] }>('/v1/admin/demos');
  if (result.kind !== 'ok') return <ApiState result={result} />;
  return (
    <div className="flex flex-col gap-4">
      <Card section="admin-demos">
        <CardContent className="flex flex-col gap-2 p-4">
          <p className="text-sm text-muted-foreground">
            {c.intro}
          </p>
          <DemoShareForm copy={t.m.admin.demo} />
        </CardContent>
      </Card>
      <Card section="admin-demos">
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm" aria-label={c.pool}>
            <thead className="text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className={cell}>{c.demo}</th>
                <th className={cell}>{t.m.admin.home.status}</th>
                <th className={cell}>{c.sharedWith}</th>
                <th className={cell}>{c.ends}</th>
                <th className={cell}>{c.lastUsed}</th>
                <th className={cell}>{c.lastReset}</th>
                <th className={cell} />
              </tr>
            </thead>
            <tbody>
              {result.data.items.map((slot) => (
                <tr key={slot.organizationId} className="border-t border-border">
                  <td className={cell}>{slot.organizationName}</td>
                  <td className={cell}>
                    {c.statuses[slot.status]}
                    {slot.lastError ? <div className="text-xs text-rose">{t.fill(c.resetFailed, { error: slot.lastError.slice(0, 200) })}</div> : null}
                  </td>
                  <td className={cell}>{slot.share?.sharedWith ?? '—'}</td>
                  <td className={cell}>{when(slot.share?.endsAt ?? null)}</td>
                  <td className={cell}>{when(slot.share?.lastUsedAt ?? null)}</td>
                  <td className={cell}>{when(slot.resetAt)}</td>
                  <td className={cell}>
                    {slot.share ? (
                      <div className="flex flex-col items-start gap-2">
                        <DemoLinks shareId={slot.share.id} copy={t.m.admin.demo} />
                        <form action={endDemoShare.bind(null, slot.share.id)}>
                          <Button type="submit" size="sm" variant="ghost">
                            {c.endNow}
                          </Button>
                        </form>
                      </div>
                    ) : slot.status !== 'RESETTING' || slot.lastError ? (
                      <form action={resetDemoSlot.bind(null, slot.organizationId)}>
                        <Button type="submit" size="sm" variant="ghost">
                          {c.resetNow}
                        </Button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
