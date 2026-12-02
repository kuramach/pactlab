import type { CleanTeamView, ThirdPartyConfirmationsList, VerifiedSourceDisclosureView, VerifiedSourcesList, VerifiedSourceView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, ProviderButton, DateField } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { I18n } from '../../../../../../lib/i18n';
import { getI18n } from '../../../../../../lib/i18n/server';
import { apiGet } from '../../../_lib/api';
import { isUuidParam } from '../../../_lib/filters';
import { OutcomeBanner } from '../../../_lib/outcome';
import { ApiState } from '../../../_lib/states';
import { keepParams, pageApiQuery, pagerLinks, readPage } from '../../../../../_components/pager';
import { CleanTeamCard } from './clean-team-card';
import { ConfirmationsCard } from './confirmations-card';
import { compareWithBank, connectSynthetic, connectSyntheticBank, connectSyntheticBuildium, pullSource, recordNda, releaseNames, revokeSource, startCrm, startNetSuite, startQuickBooks, startXero, withdrawRelease } from './actions';
import { BankLinkButton } from './bank-link';
import { BuildiumConnect } from './buildium-connect';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

const STAGE_VARIANT = { TEASER: 'neutral', NDA: 'draft', LOI: 'reviewed' } as const;

/**
 * Verified sources (T-200b, ADR 0078): the seller connects its accounting system (Intuit's own sign-in) and Pactlab
 * pulls it server to server; everyone else sees it stage by stage. Every rule is the API's: it decides who may
 * connect, what each counterparty sees, and audits every read. This page shows what the API returns.
 */
export default async function VerifiedSourcesPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { dealId } = await params;
  if (!isUuidParam(dealId)) notFound();
  const t = await getI18n();
  const c = t.m.verifiedSources;
  const search = await searchParams;
  const read = (name: string) => (typeof search[name] === 'string' ? (search[name] as string) : undefined);
  const outcome = read('outcome');
  const listed = await apiGet<VerifiedSourcesList>(`/v1/deals/${dealId}/verified-sources`);
  if (listed.kind !== 'ok') return <ApiState result={listed} t={t} />;
  const { items, liveConsent, netSuiteLiveConsent, hubSpotLiveConsent, salesforceLiveConsent, xeroConsent, buildiumLive, canManage, bankLink, bankAccountCap, bankAccountsConnected, canTriangulate } = listed.data;
  const chosen = items.find((s) => s.id === read('source')) ?? items[0];
  const bid = read('bid');
  const position = readPage(search);
  const [view, team, confirmations] = await Promise.all([
    chosen ? apiGet<VerifiedSourceDisclosureView>(`/v1/deals/${dealId}/verified-sources/${chosen.id}/disclosure${bid && isUuidParam(bid) ? `?bidId=${bid}` : ''}`) : Promise.resolve(null),
    // The clean team and independent confirmations (T-200h) run on buyer-led pacts; elsewhere the API refuses and they are not shown.
    apiGet<CleanTeamView>(`/v1/deals/${dealId}/clean-team`),
    apiGet<ThirdPartyConfirmationsList>(`/v1/deals/${dealId}/third-party-confirmations?${pageApiQuery(position)}`),
  ]);

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-extrabold tracking-tight">{c.title}</h1>
        <p className="text-sm text-muted-foreground">{c.description}</p>
        <Link href={`/deals/${dealId}/sources`} className="text-sm font-medium text-indigo-ink hover:underline">
          {c.back}
        </Link>
      </div>
      <OutcomeBanner outcome={outcome} messages={c.outcomes} t={t} />
      {outcome === 'ok-buildium' && chosen ? (
        <p role="status" className="text-sm">
          {t.fill(c.buildium.connected, { name: chosen.displayName, properties: /^\d{1,9}$/.test(read('properties') ?? '') ? (read('properties') as string) : '?' })}
        </p>
      ) : null}

      {canManage ? <Connect dealId={dealId} live={liveConsent} netSuite={netSuiteLiveConsent} hubSpot={hubSpotLiveConsent} salesforce={salesforceLiveConsent} xero={xeroConsent} t={t} /> : null}
      {canManage ? <ConnectPropertyManagement dealId={dealId} live={buildiumLive} t={t} /> : null}
      {canManage ? <ConnectBank dealId={dealId} live={bankLink} cap={bankAccountCap} used={bankAccountsConnected} t={t} /> : null}
      {canTriangulate && items.some((s) => s.kind === 'BANK') ? <Compare dealId={dealId} t={t} /> : null}

      {items.length === 0 ? (
        <EmptyState title={c.empty.title} description={canManage ? c.empty.description : `${c.empty.description} ${c.connect.sellerOnly}`} />
      ) : (
        items.map((source) => <SourceCard key={source.id} source={source} dealId={dealId} canManage={canManage} selected={source.id === chosen?.id} t={t} />)
      )}

      {chosen && view ? view.kind === 'ok' ? <Staged dealId={dealId} source={chosen} view={view.data} canManage={canManage} t={t} /> : <ApiState result={view} t={t} /> : null}

      {team.kind === 'ok' ? <CleanTeamCard dealId={dealId} team={team.data} t={t} /> : null}
      {confirmations.kind === 'ok' ? (
        <ConfirmationsCard dealId={dealId} list={confirmations.data} links={pagerLinks({ ...confirmations.data, itemCount: confirmations.data.items.length }, position, keepParams(search), '', t)} seller={canManage} t={t} />
      ) : null}
    </div>
  );
}

function Connect({ dealId, live, netSuite, hubSpot, salesforce, xero, t }: { dealId: string; live: boolean; netSuite: boolean; hubSpot: boolean; salesforce: boolean; xero: boolean; t: I18n }) {
  const c = t.m.verifiedSources.connect;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.help}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {live || netSuite || hubSpot || salesforce || xero ? (
          <div className="flex flex-wrap gap-2">
            {live ? (
              <form action={startQuickBooks.bind(null, dealId)}>
                <ProviderButton type="submit" provider="quickbooks" action="connect" label={c.quickBooks} locale={t.locale} />
              </form>
            ) : null}
            {netSuite ? (
              <form action={startNetSuite.bind(null, dealId)}>
                <ProviderButton type="submit" provider="netsuite" action="connect" label={c.netSuite} locale={t.locale} />
              </form>
            ) : null}
            {hubSpot ? (
              <form action={startCrm.bind(null, dealId, 'hubspot')}>
                <ProviderButton type="submit" provider="hubspot" action="connect" label={c.hubSpot} locale={t.locale} />
              </form>
            ) : null}
            {salesforce ? (
              <form action={startCrm.bind(null, dealId, 'salesforce')}>
                <ProviderButton type="submit" provider="salesforce" action="connect" label={c.salesforce} locale={t.locale} />
              </form>
            ) : null}
            {xero ? (
              <form action={startXero.bind(null, dealId)}>
                <ProviderButton type="submit" provider="xero" action="connect" label={c.xero} locale={t.locale} />
              </form>
            ) : null}
          </div>
        ) : (
          <p className="text-muted-foreground">{c.notConfigured}</p>
        )}
        {xero ? <p className="text-muted-foreground">{c.xeroHelp}</p> : null}
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <span className="font-medium">{c.syntheticTitle}</span>
          <span className="text-muted-foreground">{c.syntheticHelp}</span>
          <div className="flex flex-wrap gap-2">
            {(['northwind-clean', 'northwind-cooked'] as const).map((company) => (
              <form key={company} action={connectSynthetic.bind(null, dealId)}>
                <input type="hidden" name="company" value={company} />
                <Button type="submit" variant="outline" size="sm">
                  {company === 'northwind-clean' ? c.clean : c.cooked}
                </Button>
              </form>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function ConnectPropertyManagement({ dealId, live, t }: { dealId: string; live: boolean; t: I18n }) {
  const c = t.m.verifiedSources.buildium;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.help}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {live ? <BuildiumConnect dealId={dealId} locale={t.locale} words={c} /> : <p className="text-muted-foreground">{c.notConfigured}</p>}
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <span className="font-medium">{c.syntheticTitle}</span>
          <span className="text-muted-foreground">{c.syntheticHelp}</span>
          <div className="flex flex-wrap gap-2">
            {(['briarwood-clean', 'briarwood-planted'] as const).map((account) => (
              <form key={account} action={connectSyntheticBuildium.bind(null, dealId)}>
                <input type="hidden" name="account" value={account} />
                <Button type="submit" variant="outline" size="sm">
                  {account === 'briarwood-clean' ? c.clean : c.planted}
                </Button>
              </form>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function ConnectBank({ dealId, live, cap, used, t }: { dealId: string; live: boolean; cap: number; used: number; t: I18n }) {
  const c = t.m.verifiedSources.bank;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>
          {c.help} {t.fill(c.cap, { cap, used })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {used >= cap ? <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950">{t.fill(c.capReached, { cap })}</p> : null}
        {live ? (
          used < cap ? <BankLinkButton dealId={dealId} label={c.connect} busyLabel={c.opening} failedLabel={c.openFailed} locale={t.locale} /> : null
        ) : (
          <p className="text-muted-foreground">{c.notConfigured}</p>
        )}
        <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
          <span className="font-medium">{c.syntheticTitle}</span>
          <span className="text-muted-foreground">{c.syntheticHelp}</span>
          <div className="flex flex-wrap gap-2">
            {(['northwind-clean', 'northwind-cooked'] as const).map((bank) => (
              <form key={bank} action={connectSyntheticBank.bind(null, dealId)}>
                <input type="hidden" name="bank" value={bank} />
                <Button type="submit" variant="outline" size="sm">
                  {bank === 'northwind-clean' ? c.clean : c.cooked}
                </Button>
              </form>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function Compare({ dealId, t }: { dealId: string; t: I18n }) {
  const c = t.m.verifiedSources.compare;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.help}</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={compareWithBank.bind(null, dealId)}>
          <Button type="submit" variant="outline" size="sm">
            {c.run}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function SourceCard({ source, dealId, canManage, selected, t }: { source: VerifiedSourceView; dealId: string; canManage: boolean; selected: boolean; t: I18n }) {
  const c = t.m.verifiedSources.source;
  const active = source.status === 'ACTIVE';
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {source.displayName}
          <Badge variant="evidence">{t.fill(c.level, { level: source.trustLevel, label: source.trustLabel })}</Badge>
          <Badge variant={source.mode === 'LIVE' ? 'calculation' : 'neutral'}>{source.mode === 'LIVE' ? c.live : c.fixture}</Badge>
          <Badge variant={active ? 'reviewed' : 'danger'}>{active ? c.active : c.revoked}</Badge>
        </CardTitle>
        <CardDescription>{source.connectedVia === 'RINSE' ? c.viaRinse : c.viaPact}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {source.revokedLabel ? <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950">{source.revokedLabel}</p> : null}
        <p className="text-muted-foreground">
          {source.lastPull ? t.fill(c.lastPull, { status: source.lastPull.status, records: t.number(source.lastPull.records) }) : c.neverPulled}
        </p>
        {source.provenance.length > 0 ? (
          <div className="flex flex-col gap-1">
            <span className="font-medium">{c.provenanceTitle}</span>
            <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
              {source.provenance.map((p) => (
                <li key={`${p.endpoint}-${p.pulledAt}-${p.sha256}`} className="break-all">
                  {t.fill(c.provenanceRow, { endpoint: p.endpoint, status: p.httpStatus, bytes: t.number(p.bytes) })} · {t.dateTime(p.pulledAt)}
                  {p.requestId ? ` · ${t.fill(c.requestId, { id: p.requestId })}` : ''} · {t.fill(c.sha, { sha: p.sha256.slice(0, 16) })} · {p.bodyRetained ? c.bodyRetained : c.bodyNotRetained}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {!selected ? (
            <Link href={`/deals/${dealId}/sources/verified?source=${source.id}#staged`} className="font-medium text-indigo-ink hover:underline">
              {c.view}
            </Link>
          ) : null}
          {canManage && active ? (
            <>
              <form action={pullSource.bind(null, dealId, source.id)}>
                <Button type="submit" variant="outline" size="sm">
                  {c.pull}
                </Button>
              </form>
              <form action={revokeSource.bind(null, dealId, source.id)}>
                <Button type="submit" variant="ghost" size="sm">
                  {c.revoke}
                </Button>
              </form>
            </>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function Staged({ dealId, source, view, canManage, t }: { dealId: string; source: VerifiedSourceView; view: VerifiedSourceDisclosureView; canManage: boolean; t: I18n }) {
  const c = t.m.verifiedSources;
  const v = c.view;
  const pct = (share: string) => t.fill(v.percent, { value: t.number((Number(share) * 100).toFixed(1)) });
  const base = `/deals/${dealId}/sources/verified?source=${source.id}`;
  const seller = view.viewer === 'SELLER';
  const preview = view.bidId !== null;
  const releaseTo = view.bidId ?? undefined;
  const sellerLed = view.counterparties.some((cp) => cp.bidId !== null);
  return (
    <Card id="staged">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {v.title}
          <Badge variant={STAGE_VARIANT[view.stage]}>{t.fill(v.stageLine, { stage: c.stage[view.stage] })}</Badge>
        </CardTitle>
        <CardDescription>
          {seller ? v.viewerSeller : view.viewer === 'BIDDER' ? v.viewerBidder : v.viewerBuyer} {c.stageHelp[view.stage]}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5 text-sm">
        {view.revoked ? <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-950">{view.revoked.label}</p> : null}
        {view.cleanTeam.member ? <p className="rounded-md border border-border bg-muted/40 px-3 py-2">{v.cleanTeamMember}</p> : null}
        {view.trust.triangulated.length > 0 ? <p className="text-muted-foreground">{t.fill(v.triangulated, { checks: view.trust.triangulated.join('; ') })}</p> : null}

        {seller && view.counterparties.length > 0 ? (
          <section className="flex flex-col gap-2">
            <h2 className="font-medium">{v.counterpartiesTitle}</h2>
            <ul className="flex flex-col gap-1">
              {view.counterparties.map((cp) => (
                <li key={cp.bidId ?? 'pact'} className="flex flex-wrap items-center gap-2">
                  <span>{t.fill(v.counterpartyRow, { label: cp.bidId ? cp.label : v.buyer, stage: c.stage[cp.stage] })}</span>
                  {cp.bidId ? (
                    <Link href={view.bidId === cp.bidId ? `${base}#staged` : `${base}&bid=${cp.bidId}#staged`} className="font-medium text-indigo-ink hover:underline">
                      {view.bidId === cp.bidId ? v.ownView : v.preview}
                    </Link>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {view.bank ? <BankStaged bank={view.bank} t={t} /> : null}

        {view.kind === 'LEDGER' ? (
          <>
        <section className="flex flex-col gap-2">
          <h2 className="font-medium">{view.measure === 'CLOSED_WON' ? v.closedWonTitle : v.revenueTitle}</h2>
          <ul className="grid gap-1 sm:grid-cols-4">
            {view.revenueByYear.map((row) => (
              <li key={row.year} className="rounded-md border border-border px-3 py-2">
                <span className="text-muted-foreground">{row.year}</span> <span className="font-medium tabular-nums">{t.number(row.amount)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="font-medium">{v.concentrationTitle}</h2>
          <dl className="grid gap-1 sm:grid-cols-4">
            {(
              [
                [v.customers, t.number(view.concentration.customers)],
                [v.largest, pct(view.concentration.largest)],
                [v.top5, pct(view.concentration.top5)],
                [v.top10, pct(view.concentration.top10)],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="rounded-md border border-border px-3 py-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="font-medium">{v.customersTitle}</h2>
          {view.customers.length === 0 ? (
            <p className="text-muted-foreground">{v.noDetail}</p>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">{t.fill(v.shown, { count: view.customersShown })}</p>
              <ul className="divide-y divide-border rounded-md border border-border">
                {view.customers.map((customer) => (
                  <li key={customer.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <span className="font-medium">{customer.label}</span>
                    <span className={customer.name ? '' : 'text-muted-foreground'}>{customer.name ?? v.hidden}</span>
                    {customer.cleanTeamOnly ? <Badge variant="draft">{c.release.cleanOne}</Badge> : null}
                    <span className="ml-auto tabular-nums">{pct(customer.share)}</span>
                    {canManage && (preview || !sellerLed) ? (
                      <form action={releaseNames.bind(null, dealId, source.id)}>
                        <input type="hidden" name="customerKey" value={customer.key} />
                        {releaseTo ? <input type="hidden" name="bidId" value={releaseTo} /> : null}
                        <Button type="submit" variant="ghost" size="sm">
                          {c.release.one}
                        </Button>
                      </form>
                    ) : null}
                    {canManage && !sellerLed ? (
                      <form action={releaseNames.bind(null, dealId, source.id)}>
                        <input type="hidden" name="customerKey" value={customer.key} />
                        <input type="hidden" name="audience" value="CLEAN_TEAM" />
                        <Button type="submit" variant="ghost" size="sm">
                          {c.release.cleanOne}
                        </Button>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

          </>
        ) : null}

        {canManage ? <SellerControls dealId={dealId} source={source} view={view} sellerLed={sellerLed} t={t} /> : null}
      </CardContent>
    </Card>
  );
}

function BankStaged({ bank, t }: { bank: NonNullable<VerifiedSourceDisclosureView['bank']>; t: I18n }) {
  const v = t.m.verifiedSources.bank;
  return (
    <>
      <section className="flex flex-col gap-2">
        <h2 className="font-medium">{v.depositsTitle}</h2>
        <ul className="grid gap-1 sm:grid-cols-4">
          {bank.depositsByYear.map((row) => (
            <li key={row.year} className="rounded-md border border-border px-3 py-2">
              <span className="text-muted-foreground">{row.year}</span> <span className="font-medium tabular-nums">{t.number(row.amount)}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-medium">{v.accountsTitle}</h2>
        {bank.accounts.length === 0 ? (
          <p className="text-muted-foreground">{t.fill(v.accountsHidden, { count: bank.accountCount })}</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {bank.accounts.map((account) => (
              <li key={account.label}>
                {account.label}
                {account.type ? <span className="text-muted-foreground"> · {account.type}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function SellerControls({ dealId, source, view, sellerLed, t }: { dealId: string; source: VerifiedSourceView; view: VerifiedSourceDisclosureView; sellerLed: boolean; t: I18n }) {
  const c = t.m.verifiedSources;
  const labelOf = (bidId: string | null) => (bidId ? (view.counterparties.find((cp) => cp.bidId === bidId)?.label ?? bidId) : c.release.pact);
  return (
    <div className="flex flex-col gap-4 border-t border-border pt-4">
      {!sellerLed ? (
        <form action={recordNda.bind(null, dealId, source.id)} className="flex flex-col gap-2">
          <span className="font-medium">{c.nda.title}</span>
          <span className="text-muted-foreground">{c.nda.help}</span>
          <label className="flex max-w-xs flex-col gap-1 text-xs font-medium">
            {c.nda.date}
            <DateField name="signedOn" required className="rounded-md border border-border px-2 py-1 text-sm" clock={t.clock} />
          </label>
          <div>
            <Button type="submit" variant="outline" size="sm">
              {c.nda.submit}
            </Button>
          </div>
        </form>
      ) : null}

      <form action={releaseNames.bind(null, dealId, source.id)} className="flex flex-col gap-2">
        <span className="font-medium">{c.release.title}</span>
        <span className="text-muted-foreground">{c.release.help}</span>
        {sellerLed ? (
          <label className="flex max-w-xs flex-col gap-1 text-xs font-medium">
            {c.release.to}
            <select name="bidId" required defaultValue={view.bidId ?? ''} className="rounded-md border border-border px-2 py-1 text-sm">
              {view.counterparties
                .filter((cp) => cp.bidId)
                .map((cp) => (
                  <option key={cp.bidId} value={cp.bidId ?? ''}>
                    {t.fill(c.view.counterpartyRow, { label: cp.label, stage: c.stage[cp.stage] })}
                  </option>
                ))}
            </select>
          </label>
        ) : null}
        <div>
          <Button type="submit" size="sm">
            {c.release.all}
          </Button>
        </div>
      </form>
      {!sellerLed ? (
        <form action={releaseNames.bind(null, dealId, source.id)}>
          <input type="hidden" name="audience" value="CLEAN_TEAM" />
          <Button type="submit" variant="outline" size="sm">
            {c.release.cleanAll}
          </Button>
        </form>
      ) : null}

      {view.releases.length > 0 ? (
        <section className="flex flex-col gap-2">
          <span className="font-medium">{c.release.logTitle}</span>
          <ul className="flex flex-col gap-1">
            {view.releases.map((release) => (
              <li key={release.id} className="flex flex-wrap items-center gap-2">
                <span>
                  {labelOf(release.bidId)}{release.audience === 'CLEAN_TEAM' ? ` (${c.release.audienceCleanTeam})` : ''} · {t.fill(c.release.logRow, { scope: release.scope === 'ALL' ? c.release.scopeAll : t.fill(c.release.scopeRecords, { count: release.customers }), date: t.date(release.releasedAt) })}
                </span>
                {release.withdrawnAt ? (
                  <span className="text-muted-foreground">{t.fill(c.release.withdrawnOn, { date: t.date(release.withdrawnAt) })}</span>
                ) : (
                  <form action={withdrawRelease.bind(null, dealId, source.id, release.id)}>
                    <Button type="submit" variant="ghost" size="sm">
                      {c.release.withdraw}
                    </Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
