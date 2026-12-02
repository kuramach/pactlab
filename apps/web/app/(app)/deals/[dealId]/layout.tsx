import { DEAL_STAGES, type CompanyType } from '@pactlab/domain';
import { Badge, Button, NextStep, PageHeader, StageTrack, Visibility } from '@pactlab/ui';
import { FileText } from 'lucide-react';
import { generateReport } from '../../reports/actions';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { apiGet, dealsApi } from '../_lib/api';
import { guideHidden } from '../../_lib/guide-actions';
import { DealTabs } from '../_lib/deal-tabs';
import { Showcase } from '../_lib/showcase';
import { isUuidParam } from '../_lib/filters';
import { partyLabel } from '../_lib/labels';
import { getI18n } from '../../../../lib/i18n/server';
import { ApiState } from '../_lib/states';
import { TeamButton } from '../_lib/team-button';
import { LivePeriodBanner } from '../_lib/live-period-banner';
import { can, dealViewer } from '../_lib/viewer';
import { moveStage } from './stage-actions';
import { nextStep, visibilityLine } from '../_lib/next-step';
import { loadPactState } from '../_lib/pact-state';

/**
 * Deal workspace: who is buying whom, the deal type and stage, and tabs for
 * every part of the diligence. Breadcrumbs always lead back to Home and My deals.
 */
export default async function DealLayout({ children, params }: { children: ReactNode; params: Promise<{ dealId: string }> }) {
  const { dealId } = await params;
  if (!isUuidParam(dealId)) notFound();
  const t = await getI18n();
  const words = t.m.pact;
  const crumbs = words.breadcrumbs;
  const [deal, parties, members, viewer, suggestions] = await Promise.all([
    dealsApi.get(dealId),
    dealsApi.parties(dealId),
    dealsApi.members(dealId),
    dealViewer(dealId),
    // Connected apps' suggestions (T-084b): buyer side only; the API refuses anyone else.
    apiGet<{ total: number; connectable: boolean }>(`/v1/deals/${dealId}/agent-proposals?status=PENDING&limit=1`),
  ]);
  // The tab shows where suggestions can arrive (apps may connect) or some already have.
  const pendingSuggestions = suggestions.kind === 'ok' && (suggestions.data.connectable || suggestions.data.total > 0) ? suggestions.data.total : null;
  if (deal.kind !== 'ok') {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader breadcrumbs={[{ href: '/', label: crumbs.home }, { href: '/deals', label: crumbs.deals }, { label: crumbs.deal }]} title={crumbs.deal} />
        <ApiState result={deal} t={t} />
      </div>
    );
  }
  const buyer = parties.kind === 'ok' ? parties.data.items.find((party) => party.role === 'BUYER') : undefined;
  const seller = parties.kind === 'ok' ? parties.data.items.find((party) => party.role === 'SELLER') : undefined;
  // Founder-side (T-083): the seller is the founder's own startup, raising a round.
  const venture = seller?.companyType === 'VENTURE_RAISE';
  const sellerLed = deal.data.initiatedBy === 'SELLER';

  // An investor in a pooled vehicle (T-141): their own seat and the published investor view, no deal tabs.
  if (viewer.role === 'INVESTOR') {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader tone="navy" eyebrow={words.eyebrow.investment} breadcrumbs={[{ href: '/', label: crumbs.home }, { label: deal.data.name }]} title={deal.data.name} description={t.fill(words.description.pooled, { target: deal.data.targetName })} />
        <LivePeriodBanner deal={deal.data} t={t} />
        {children}
      </div>
    );
  }

  // A bidder (T-097) works in their own bid only: no deal tabs, no team, nothing of the seller's side.
  if (viewer.role === 'BIDDER') {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          tone="navy"
          eyebrow={words.eyebrow.bid}
          breadcrumbs={[{ href: '/', label: crumbs.home }, { label: deal.data.name }]}
          title={deal.data.name}
          description={t.fill(venture ? words.description.raisingRound : words.description.forSale, { target: deal.data.targetName })}
        />
        <LivePeriodBanner deal={deal.data} t={t} />
        {children}
      </div>
    );
  }

  // One next step and who can see this pact (T-213c, mock A2): read from the pact's state, changing nothing.
  const state = await loadPactState({
    dealId,
    role: viewer.role,
    sellerLed,
    stage: deal.data.stage,
    members: members.kind === 'ok' ? members.data.items : [],
    buyerName: buyer ? partyLabel(buyer) : null,
  });
  const step = nextStep(state, t);
  const counterparty = viewer.role === 'TARGET_CONTRIBUTOR';

  return (
    <div className="flex flex-col gap-6">
      <div>
        <PageHeader
          tone="navy"
          eyebrow={words.eyebrow.workspace}
          breadcrumbs={[{ href: '/', label: crumbs.home }, { href: '/deals', label: crumbs.deals }, { label: deal.data.name }]}
          title={deal.data.name}
          description={
            sellerLed && seller ? (
              <>
                <span className="font-semibold text-white">{partyLabel(seller)}</span> {venture ? words.description.raisingFromInvestors : words.description.forSaleToBidders}
              </>
            ) : venture && seller ? (
              <>
                <span className="font-semibold text-white">{partyLabel(seller)}</span> {words.description.raising}
              </>
            ) : buyer && seller ? (
              <>
                <span className="font-semibold text-white">{partyLabel(buyer)}</span> {words.description.acquiring}{' '}
                <span className="font-semibold text-white">{partyLabel(seller)}</span>
              </>
            ) : (
              deal.data.targetName
            )
          }
          actions={
            <div className="flex flex-col items-stretch gap-3 sm:items-end">
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              {/* The complete record of this pact as a versioned PDF (T-110). */}
              <form action={generateReport.bind(null, 'PACT', dealId)}>
                <Button type="submit" variant="outline" size="sm">
                  <FileText aria-hidden className="h-4 w-4" /> {words.report}
                </Button>
              </form>
              {/* What the report holds, before it is made (T-213g, item 26): the reader's own view of the pact. */}
              <details className="text-small text-white/80">
                <summary className="cursor-pointer underline-offset-2 hover:underline">{words.reportIncludes.summary}</summary>
                <p className="mt-1 max-w-xs">{counterparty ? words.reportIncludes.guest : words.reportIncludes.team}</p>
              </details>
              {members.kind === 'ok' ? <TeamButton dealId={dealId} members={members.data.items.filter((member) => member.status === 'ACTIVE')} /> : null}
              </div>
              {step ? <NextStep label={words.nextStep.label} title={step.title} detail={step.detail} action={{ href: step.href, label: step.action }} /> : null}
            </div>
          }
          meta={
            <>
              {/* A seller-led pact reads as a sale (T-213b item 15): "For sale", not the buyer's deal type. */}
              <Badge className="border-white/20 bg-white/10 text-white">
                {sellerLed ? (venture ? words.sellerSide.raising : words.sellerSide.forSale) : ((t.m.common.dealTypes as Record<string, string>)[deal.data.transactionType] ?? deal.data.transactionType)}
              </Badge>
              {deal.data.status === 'ARCHIVED' ? <Badge className="border-white/20 bg-white/10 text-white">{words.archived}</Badge> : null}
              {/* One stage track, the only place the stage shows (T-213a); whoever may draft moves it from here, after a confirmation. */}
              <StageTrack
                className="w-full"
                label={words.stageTrack.label}
                title={t.fill(words.stageTrack.phase, { phase: (sellerLed ? words.sellerSide.phases : t.m.common.phases)[deal.data.phase] })}
                stages={DEAL_STAGES.map((stage) => ({ key: stage, label: (sellerLed ? (venture ? words.sellerSide.raise : words.sellerSide.sale) : t.m.common.stages)[stage] }))}
                current={deal.data.stage}
                move={
                  can.draft(viewer.role)
                    ? { action: moveStage.bind(null, dealId), prompt: words.stageTrack.prompt, confirm: words.stageTrack.move, cancel: words.stageTrack.cancel, notes: { CLOSED: words.stageTrack.closing } }
                    : undefined
                }
              />
              <Visibility className="w-full" link={{ href: `/deals/${dealId}/team`, label: words.visibility.whoSees }}>
                {visibilityLine(state, t)}
              </Visibility>
            </>
          }
        />
        <DealTabs dealId={dealId} companyType={(seller?.companyType as CompanyType | null | undefined) ?? null} packModules={deal.data.packModules ?? []} sellerLed={sellerLed} counterparty={counterparty} role={viewer.role} confidentialNote={counterparty ? null : sellerLed ? words.visibility.tabBidders : words.visibility.tab} pendingSuggestions={pendingSuggestions} packName={seller?.companyType ? t.m.common.companyTypes[seller.companyType as CompanyType] : null} words={words.tabs} />
      </div>
      {/* Past its live period the pact is read-only (T-087b). */}
      <LivePeriodBanner deal={deal.data} t={t} />
      {/* The guided tour and "Why this matters" (2026-11-13); each person can hide it. */}
      {(await guideHidden()) ? null : <Showcase dealId={dealId} companyType={(seller?.companyType as CompanyType | null | undefined) ?? null} sellerLed={sellerLed} role={viewer.role} packModules={deal.data.packModules ?? []} />}
      {children}
    </div>
  );
}
