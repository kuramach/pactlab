import type { Page, PrepInviteView, RinseSetView, SourcePlanResponse, VerifiedSourcesList } from '@pactlab/contracts';
import { type Accent, Glossed, IconTile, Notice } from '@pactlab/ui';
import { Factory, FileText, GitBranch, ListChecks, Receipt } from 'lucide-react';
import { Badge, Button, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, ProviderButton, type ProviderId } from '@pactlab/ui';
import { COMPANY_TYPE_LABELS, IMPORT_TARGET_DEFINITIONS, type ImportTarget, formatNumber, packFor } from '@pactlab/domain';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getI18n } from '../../../../../lib/i18n/server';
import type { I18n } from '../../../../../lib/i18n';
import { apiGet, dealsApi } from '../../_lib/api';
import { Slots } from '../../_lib/slots';
import { isUuidParam } from '../../_lib/filters';
import { describeLookback } from '../../_lib/lookback';
import { LookbackField } from './lookback-field';
import { setLookback } from './lookback-actions';
import { setPackModules } from './module-actions';
import { failureHint, HEALTH_TEXT, PROVIDER_LABELS, sourceHealth } from '../../_lib/sources';
import { ApiState } from '../../_lib/states';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../../../../_components/pager';
import { can, dealViewer } from '../../_lib/viewer';
import { IntakePanel, type IntakeView } from '../documents/intake-panel';
import { SourcesPanel, type SourcesView } from '../documents/sources-panel';
import { PrepInvites } from '../documents/prep-invites';
import { RinseImport } from '../documents/rinse-import';
import { RinseSets } from '../documents/rinse-provenance';
import { catalogIdOf, collectConnectors } from '../../_lib/connector-collect';
import { ConnectorCatalog } from './connector-catalog';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

const HEALTH_VARIANT = { synced: 'calculation', issues: 'draft', failed: 'danger', never: 'neutral' } as const;

const number = { format: (value: number | bigint) => formatNumber(value) };

/** Connect screens for sources whose live API is available. */
const API_ROUTES: Partial<Record<SourcePlanResponse['sources'][number]['kind'], { route: string; provider: ProviderId }>> = { CODE: { route: 'github', provider: 'github' } };

const SOURCE_LOOK = {
  BILLING: { icon: Receipt, accent: 'indigo' },
  CODE: { icon: GitBranch, accent: 'navy' },
  DELIVERY: { icon: ListChecks, accent: 'amber' },
  DOCUMENTS: { icon: FileText, accent: 'rose' },
  INDUSTRY: { icon: Factory, accent: 'teal' },
} as const satisfies Record<string, { icon: typeof Receipt; accent: Accent }>;

/**
 * The pack's optional modules (T-199): each one's words, whether it is on, and the switch. The API decides who may
 * switch it and audits the change; off, the pact reads its industry pack as it is.
 */
function Modules({ plan, dealId, t }: { plan: SourcePlanResponse; dealId: string; t: I18n }) {
  const c = t.m.sources.plan;
  const words = t.m.pactWizard.party;
  const modules = plan.modules ?? [];
  if (modules.length === 0) return null;
  const on = modules.filter((module) => module.on).map((module) => module.id);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{c.modulesTitle}</CardTitle>
        <CardDescription>{c.modulesHelp}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {modules.map((module) => (
          <form key={module.id} action={setPackModules.bind(null, dealId)} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border p-3 text-sm">
            <span className="flex max-w-prose flex-col gap-1">
              <span className="flex items-center gap-2 font-medium">
                {module.id === 'AI_PLATFORM' ? words.aiPlatform : module.label}
                <Badge variant={module.on ? 'calculation' : 'neutral'}>{module.on ? c.moduleOn : c.moduleOff}</Badge>
              </span>
              <span className="text-muted-foreground">{module.id === 'AI_PLATFORM' ? words.aiPlatformDetail : module.description}</span>
            </span>
            {(module.on ? on.filter((id) => id !== module.id) : [...on, module.id]).map((id) => (
              <input key={id} type="hidden" name="module" value={id} />
            ))}
            <Button type="submit" variant={module.on ? 'outline' : 'default'} size="sm">
              {module.on ? c.switchOff : c.switchOn}
            </Button>
          </form>
        ))}
      </CardContent>
    </Card>
  );
}

/** The checklist of sources this deal's seller type calls for, each with API and upload options. */
function SourcePlan({ plan, dealId, t }: { plan: SourcePlanResponse; dealId: string; t: I18n }) {
  const c = t.m.sources.plan;
  const connected = plan.sources.filter((source) => source.status === 'CONNECTED').length;
  return (
    <section className="flex flex-col gap-3" aria-labelledby="source-plan">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="source-plan" className="text-section font-bold tracking-tight">
          {c.title}
        </h2>
        <span className="text-sm text-muted-foreground">
          {t.fill(c.connectedOf, { connected, total: plan.sources.length })}
          {plan.companyType ? <Slots text={c.forType} slots={{ type: <Glossed text={COMPANY_TYPE_LABELS[plan.companyType]} /> }} /> : null}
        </span>
      </div>
      {plan.note ? <p className="text-sm text-muted-foreground">{plan.note}</p> : null}
      <ul className="grid gap-3 md:grid-cols-2">
        {plan.sources.map((source) => {
          const api = source.methods.find((method) => method.method === 'API');
          const upload = source.methods.find((method) => method.method === 'UPLOAD');
          return (
            <li key={source.kind}>
              <Card className="h-full">
                <CardHeader className="flex flex-col gap-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <IconTile accent={source.status === 'CONNECTED' ? 'teal' : SOURCE_LOOK[source.kind].accent}>
                        {(() => {
                          const Icon = SOURCE_LOOK[source.kind].icon;
                          return <Icon />;
                        })()}
                      </IconTile>
                      <div className="flex flex-col">
                        <span className="text-xs font-bold uppercase tracking-wide text-slate-text">{source.label}</span>
                        <CardTitle>{source.providerLabel}</CardTitle>
                      </div>
                    </div>
                    <Badge variant={source.status === 'CONNECTED' ? 'calculation' : 'neutral'}>
                      {source.status === 'CONNECTED' ? c.connected : c.notConnected}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 text-sm">
                  <p>
                    <Glossed text={source.why} />
                  </p>
                  <p className="text-xs text-muted-foreground">
                    <Slots text={c.produces} slots={{ value: <Glossed text={source.produces} /> }} />
                  </p>
                  {source.connections.length > 0 ? (
                    <ul className="flex flex-col gap-1 text-xs">
                      {source.connections.map((connection) => (
                        <li key={connection.id}>
                          <Glossed text={connection.displayName} /> · {connection.mode === 'FIXTURE' ? c.fixtureData : c.live}
                          {connection.lastSyncStatus ? ` · ${connection.lastSyncStatus.toLowerCase()}` : ''}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-2">
                    {api?.availability === 'AVAILABLE' && API_ROUTES[source.kind] ? (
                      // The provider's own button (T-203, T-213b): it opens Pactlab's connect screen for that provider.
                      <ProviderButton
                        href={`/deals/${dealId}/sources/${API_ROUTES[source.kind]?.route}`}
                        provider={API_ROUTES[source.kind]?.provider ?? 'github'}
                        action="connect"
                        size="sm"
                        locale={t.locale}
                        label={t.fill(c.connectApi, { provider: source.providerLabel, api: 'API' })}
                      />
                    ) : null}
                    {source.upload && upload?.availability === 'AVAILABLE' ? (
                      <Link
                        href={source.kind === 'INDUSTRY' ? '#industry-data' : source.upload.format === 'CSV' ? `/deals/${dealId}/sources/upload` : `/deals/${dealId}/documents`}
                        className={buttonVariants({ size: 'sm', variant: 'outline' })}
                      >
                        {source.upload.label}
                      </Link>
                    ) : null}
                  </div>
                  {source.kind === 'BILLING' ? (
                    <p className="text-xs text-muted-foreground">
                      <Slots
                        text={c.billingAny}
                        slots={{
                          link: (
                            <a href="/billing-template.csv" className="text-indigo-ink underline">
                              {c.template}
                            </a>
                          ),
                        }}
                      />
                    </p>
                  ) : null}
                  {source.upload ? null : (
                    <p className="text-xs text-muted-foreground">
                      <Glossed text={c.apiOnly} />
                    </p>
                  )}
                  {/* Not built yet: said in words, never a button that does nothing (T-213a). */}
                  {source.upload && upload?.availability !== 'AVAILABLE' ? <p className="text-xs text-muted-foreground">{t.fill(c.uploadComingSoon, { upload: source.upload.label })}</p> : null}
                  {api?.availability === 'NEXT' ? (
                    <p className="text-xs text-muted-foreground">
                      <Glossed text={t.fill(c.comingNext, { provider: source.providerLabel })} />
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Every source connected to a deal — billing exports, GitHub, Jira — with
 * mode, last sync and what it produced. Read-only; provenance first.
 * Since T-213d (the UX review's item 7) every way evidence arrives sits here
 * together: the sources to collect, the checklist of what this pact needs with
 * the request to the seller, the data room, and Pactlab Rinse.
 */
export default async function DealSourcesPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { dealId } = await params;
  const t = await getI18n();
  const c = t.m.sources.page;
  const search = await searchParams;
  const { started, imported, created, unchanged, cancelled, replayed, checked } = search;
  const importsAt = readPage(search, 'imp');
  const setsAt = readPage(search, 'sets');
  const invitesAt = readPage(search, 'invites');
  // Which import finished: billing or a pack extract (the query carries the target).
  const importedLabel = imported && imported in IMPORT_TARGET_DEFINITIONS ? IMPORT_TARGET_DEFINITIONS[imported as ImportTarget].label : 'Billing export';
  if (!isUuidParam(dealId)) notFound();
  const deal = `/v1/deals/${encodeURIComponent(dealId)}`;
  const [sources, plan, synthetic, targets, viewer, ai, intake, documentSources, rinseSets, verified] = await Promise.all([
    dealsApi.sources(dealId),
    dealsApi.sourcePlan(dealId),
    apiGet<{ allowed: boolean }>('/v1/synthetic-sources'),
    dealsApi.importTargets(dealId),
    dealViewer(dealId),
    apiGet<{ enabled: boolean }>('/v1/ai/status'),
    apiGet<IntakeView>(`${deal}/intake`),
    apiGet<SourcesView>(`${deal}/document-sources`),
    apiGet<Page<RinseSetView>>(`${deal}/rinse-sets?${pageApiQuery(setsAt)}`),
    apiGet<VerifiedSourcesList>(`${deal}/verified-sources`),
  ]);
  // Prep invites for Pactlab Rinse preparers (T-178b): the pact's own side only.
  const prepInvites = documentSources.kind === 'ok' && !documentSources.data.seller ? await apiGet<Page<PrepInviteView>>(`${deal}/rinse/prep-invites?${pageApiQuery(invitesAt)}`) : null;
  const aiOn = ai.kind === 'ok' && ai.data.enabled;
  const writer = can.draft(viewer.role);
  const hasSeller = viewer.members.some((member) => member.role === 'TARGET_CONTRIBUTOR' && member.status === 'ACTIVE');
  const docs = t.m.documents;
  const uploads = await dealsApi.uploads(dealId, importsAt.cursor);
  // Industry-pack extracts (ADR 0010); billing has its own card above.
  const packTargets = targets.kind === 'ok' ? targets.data.items.filter((item) => item.target !== 'BILLING_INVOICE_LINE') : [];
  // Every connector Pactlab supports (T-213g): what is connected on this pact, and what is live in this environment.
  const companyType = plan.kind === 'ok' ? plan.data.companyType : null;
  const connectedHere = new Set<string>([
    ...(sources.kind === 'ok' ? sources.data.items.map((source) => catalogIdOf(source.provider)) : []),
    ...(documentSources.kind === 'ok' ? documentSources.data.items.map((source) => source.provider) : []),
    ...(verified.kind === 'ok' ? verified.data.items.map((source) => catalogIdOf(source.provider)) : []),
    ...(rinseSets.kind === 'ok' && rinseSets.data.items.length > 0 ? ['rinse'] : []),
  ]);
  const v = verified.kind === 'ok' ? verified.data : null;
  const liveHere = new Set<string>([
    ...(v?.liveConsent ? ['quickbooks'] : []),
    ...(v?.xeroConsent ? ['xero'] : []),
    ...(v?.netSuiteLiveConsent ? ['netsuite'] : []),
    ...(v?.hubSpotLiveConsent ? ['hubspot'] : []),
    ...(v?.salesforceLiveConsent ? ['salesforce'] : []),
    ...(v?.bankLink ? ['plaid'] : []),
    ...(plan.kind === 'ok' && plan.data.sources.some((source) => source.kind === 'CODE' && source.methods.some((method) => method.method === 'API' && method.availability === 'AVAILABLE')) ? ['github'] : []),
    ...(documentSources.kind === 'ok' ? (documentSources.data.providers ?? []).map((provider) => provider.provider) : []),
  ]);
  const collect = collectConnectors({ dealId, industry: companyType ? packFor(companyType).slug : null, connected: connectedHere, switches: { buildiumLive: v?.buildiumLive ?? false }, liveHere });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-section font-bold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">{c.description}</p>
      </div>

      {started ? (
        <Notice tone="success">
          {c.started}
        </Notice>
      ) : null}

      {imported ? (
        <Notice tone="success">
          {replayed ? (
            <>{t.fill(c.replayed, { label: importedLabel })}</>
          ) : (
            <>
              {t.fill(c.imported, { label: importedLabel, created: Number(created ?? 0), unchanged: Number(unchanged ?? 0) })}
              {importedLabel === 'Billing export' || importedLabel === 'Invoice lines' ? (
                c.financesInclude
              ) : checked ? (
                <Slots
                  text={c.checksRan}
                  slots={{
                    link: (
                      <Link href={`/deals/${dealId}/findings`} className="font-semibold underline">
                        {c.checksLink}
                      </Link>
                    ),
                  }}
                />
              ) : (
                <Slots
                  text={c.metricsRead}
                  slots={{
                    link: (
                      <Link href={`/deals/${dealId}/findings`} className="font-semibold underline">
                        {c.metricsLink}
                      </Link>
                    ),
                  }}
                />
              )}
            </>
          )}
        </Notice>
      ) : null}
      {cancelled ? (
        <p role="status" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
          {c.cancelled}
        </p>
      ) : null}

      {plan.kind === 'ok' ? <SourcePlan plan={plan.data} dealId={dealId} t={t} /> : null}

      {intake.kind === 'ok' ? (
        <Card>
          <CardContent className="pt-6">
            <IntakePanel copy={docs.intake} dealId={dealId} intake={intake.data} writer={writer} aiOn={aiOn} hasSeller={hasSeller} part="checklist" />
          </CardContent>
        </Card>
      ) : null}

      {documentSources.kind === 'ok' ? (
        <Card id="data-room">
          <CardHeader>
            <CardTitle>{documentSources.data.seller ? docs.page.driveFolders : docs.page.dataRoom}</CardTitle>
          </CardHeader>
          <CardContent>
            <SourcesPanel clock={t.clock} copy={docs.sourcesPanel} folderCopy={docs.folder} dealId={dealId} sources={documentSources.data} aiOn={aiOn} justConnected={typeof search['source'] === 'string' ? search['source'] : null} />
          </CardContent>
        </Card>
      ) : null}

      {documentSources.kind === 'ok' && (writer || documentSources.data.seller) ? (
        <Card id="rinse">
          <CardHeader>
            <CardTitle>{docs.page.rinseTitle}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            {rinseSets.kind === 'ok' ? (
              <div className="flex flex-col gap-2">
                <RinseSets dealId={dealId} sets={rinseSets.data.items} t={t} />
                <Pager label={docs.page.rinsedPages} base={`/deals/${dealId}/sources`} links={pagerLinks({ ...rinseSets.data, itemCount: rinseSets.data.items.length }, setsAt, keepParams(search), 'sets')} />
              </div>
            ) : (
              <ApiState result={rinseSets} />
            )}
            <RinseImport dealId={dealId} seller={documentSources.data.seller ?? false} copy={docs.rinseImport} panelCopy={docs.sourcesPanel} fileDrop={t.m.common.fileDrop} />
            {writer && prepInvites?.kind === 'ok' ? (
              <div className="flex flex-col gap-2 border-t border-border pt-4">
                <h3 className="text-body font-semibold">{docs.page.preparers}</h3>
                <PrepInvites dealId={dealId} invites={prepInvites.data.items} copy={docs.prep} />
                <Pager label={docs.page.prepPages} base={`/deals/${dealId}/sources`} links={pagerLinks({ ...prepInvites.data, itemCount: prepInvites.data.items.length }, invitesAt, keepParams(search), 'invites')} />
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
      {plan.kind === 'ok' ? <Modules plan={plan.data} dealId={dealId} t={t} /> : null}

      {packTargets.length > 0 ? (
        <Card id="industry-data">
          <CardHeader>
            <CardTitle>{c.industryTitle}</CardTitle>
            <CardDescription>{c.industryDescription}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {packTargets.map((item) => (
              <div key={item.target} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm">
                <span className="font-medium">{item.label}</span>
                <span className="flex items-center gap-3">
                  <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(item.templateCsv)}`} download={item.fileName} className="text-indigo-ink underline">
                    {c.template}
                  </a>
                  <Link href={`/deals/${dealId}/sources/upload?target=${item.target}`} className={buttonVariants({ size: 'sm', variant: 'outline' })}>
                    {t.fill(c.upload, { label: t.inText(item.label) })}
                  </Link>
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <ConnectorCatalog view={collect} industry={companyType ? t.m.common.companyTypes[companyType] : null} t={t} />

      <p className="text-sm text-muted-foreground">
        <Slots
          text={c.verified}
          slots={{
            link: (
              <Link href={`/deals/${dealId}/sources/verified`} className="font-semibold text-indigo-ink hover:underline">
                {c.verifiedLink}
              </Link>
            ),
          }}
        />
      </p>

      {synthetic.kind === 'ok' && synthetic.data.allowed ? (
        <p className="text-sm text-muted-foreground">
          <Slots
            text={c.testing}
            slots={{
              link: (
                <Link href={`/deals/${dealId}/sources/synthetic`} className="font-semibold text-indigo-ink hover:underline">
                  {c.syntheticLink}
                </Link>
              ),
            }}
          />
        </p>
      ) : null}

      <h2 className="text-section font-bold tracking-tight">{c.connectedTitle}</h2>

      {sources.kind !== 'ok' ? (
        <ApiState result={sources} />
      ) : sources.data.items.length === 0 ? (
        <EmptyState title={c.emptyTitle} description={c.emptyDescription} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {sources.data.items.map((source) => {
            const health = sourceHealth(source);
            const run = source.lastSyncRun;
            return (
              <Card key={source.id}>
                <CardHeader className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-col">
                      <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        <Glossed text={PROVIDER_LABELS[source.provider] ?? source.provider} />
                      </span>
                      <CardTitle>{source.displayName}</CardTitle>
                    </div>
                    <Badge variant={HEALTH_VARIANT[health]}>{HEALTH_TEXT[health]}</Badge>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge>{source.mode === 'FIXTURE' ? c.fixtureData : c.live}</Badge>
                    <Badge>{source.evidenceVisibility === 'SHARED' ? c.sharedWithTarget : c.buyerOnly}</Badge>
                    {source.status !== 'ACTIVE' ? <Badge variant="danger">{c.disabled}</Badge> : null}
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 text-sm">
                  <dl className="grid grid-cols-3 gap-2" data-numeric>
                    <div>
                      <dt className="text-muted-foreground">{c.evidence}</dt>
                      <dd className="font-mono text-lg">{number.format(source.evidenceCount)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{c.lastPull}</dt>
                      <dd className="font-mono text-lg">{run ? number.format(run.recordsSeen) : '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">{c.sourceIssues}</dt>
                      <dd className="font-mono text-lg">{run ? number.format(run.issuesCount) : '—'}</dd>
                    </div>
                  </dl>
                  {source.repositorySummary ? (
                    <div className="flex flex-col gap-1">
                      <p className="text-muted-foreground" data-numeric>
                        {t.fill(t.m.sources.repositories.counts, {
                          total: t.number(Object.entries(source.repositorySummary).reduce((sum, [state, count]) => (state === 'REMOVED' ? sum : sum + count), 0)),
                          synced: t.number(source.repositorySummary.SYNCED + source.repositorySummary.ISSUES),
                          failed: t.number(source.repositorySummary.FAILED + source.repositorySummary.RATE_LIMITED),
                          never: t.number(source.repositorySummary.NEVER),
                        })}
                      </p>
                      <Link href={`/deals/${dealId}/sources/github/${source.id}`} className="font-medium text-indigo-ink hover:underline">
                        {t.m.sources.repositories.openRepositories}
                      </Link>
                    </div>
                  ) : health === 'failed' ? (
                    <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-900">
                      {failureHint(run?.errorClass ?? null)}
                    </p>
                  ) : null}
                  {health === 'issues' ? (
                    <p className="text-muted-foreground">{c.gaps}</p>
                  ) : null}
                  {source.lookbackMonths !== null ? (
                    <div className="flex flex-col gap-2">
                      <p>
                        <span className="text-muted-foreground">{c.historyWindow}</span>
                        <span className="font-medium">{describeLookback(source.lookbackMonths)}</span>
                        <span className="text-muted-foreground">{c.windowNote}</span>
                      </p>
                      <form action={setLookback.bind(null, dealId, source.id)} className="flex flex-col gap-2">
                        <LookbackField current={source.lookbackMonths} copy={t.m.sources.lookback} />
                        <Button type="submit" variant="outline">
                          {c.changeWindow}
                        </Button>
                      </form>
                    </div>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    {run?.completedAt ? t.fill(c.lastSynced, { date: new Date(run.completedAt).toUTCString() }) : c.noSync}
                    {run ? t.fill(c.connector, { version: run.connectorVersion }) : ''}
                  </p>
                  {source.evidenceCount > 0 ? (
                    <Link href={`/deals/${dealId}/evidence`} className="font-medium text-indigo-ink hover:underline">
                      {c.browse}
                    </Link>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <section aria-labelledby="imports" className="flex flex-col gap-3">
        <h2 id="imports" className="text-section font-bold tracking-tight">
          {c.importsTitle}
        </h2>
        <p className="text-sm text-muted-foreground">{c.importsDescription}</p>
        {uploads.kind !== 'ok' ? (
          <ApiState result={uploads} />
        ) : uploads.data.items.length === 0 ? (
          <EmptyState title={c.noFiles} description={c.noFilesDescription} />
        ) : (
          <div className="rounded-md border border-border">
            <ul className="divide-y divide-border text-sm">
              {uploads.data.items.map((upload) => (
                <li key={upload.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <Link href={`/deals/${dealId}/sources/upload/${upload.id}`} className="font-medium hover:underline">
                    {upload.fileName}
                  </Link>
                  <span className="text-muted-foreground">{t.fill(c.importRow, { label: IMPORT_TARGET_DEFINITIONS[upload.target].label, count: number.format(upload.rowCount) })}</span>
                  <Badge variant={UPLOAD_STATUS[upload.status].variant}>{c.uploadStatus[upload.status]}</Badge>
                  {upload.supersedesUploadId ? <Badge>{c.reimport}</Badge> : null}
                  {upload.withdrawal ? <span className="text-muted-foreground">“{upload.withdrawal.reason}”</span> : null}
                  {upload.canDelete && upload.status === 'IMPORTED' ? (
                    <Link href={`/deals/${dealId}/sources/upload/${upload.id}?delete=1#delete`} className="ml-auto text-sm text-muted-foreground underline hover:text-foreground" aria-label={t.fill(c.deleteLabel, { name: upload.fileName })}>
                      {c.delete}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
            <Pager label={c.pagerLabel} base={`/deals/${dealId}/sources`} links={pagerLinks({ ...uploads.data, itemCount: uploads.data.items.length }, importsAt, keepParams(search), 'imp')} />
          </div>
        )}
      </section>
    </div>
  );
}

const UPLOAD_STATUS = {
  UPLOADED: { variant: 'draft' },
  IMPORTED: { variant: 'reviewed' },
  WITHDRAWN: { variant: 'danger' },
  PURGED: { variant: 'neutral' },
  REJECTED: { variant: 'danger' },
} as const;
