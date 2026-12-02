import { AiBadge, Card, CardContent, CardHeader, CardTitle, EmptyState, Glossed } from '@pactlab/ui';
import type { DocumentProvenanceView, Page, PrepInviteView, RinseSetView } from '@pactlab/contracts';
import Link from 'next/link';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../../../../_components/pager';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet, dealsApi } from '../../_lib/api';
import { PrepInvites } from './prep-invites';
import { RinseImport } from './rinse-import';
import { RinseProvenance, RinseSets } from './rinse-provenance';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { can, dealViewer } from '../../_lib/viewer';
import { ExtractionAssistant, ReadSpreadsheet } from './extraction-assistant';
import { IntakePanel, type IntakeView } from './intake-panel';
import { RequestsCard, type DocumentRequestView } from './requests-card';
import { SourcesPanel, type SourcesView } from './sources-panel';
import { DocumentLibrary } from './library';
import { Pending } from '../../../../_components/pending';
import { importTargetOf, TABLE_TYPES } from './spreadsheets';
import { libraryHref } from './library-href';
import { ReviewQueue } from './review-queue';
import { DocumentUploader } from './uploader';
import { AI_UNAVAILABLE } from './ai-messages';
import { AskBox } from './ask-box';
import { PdfPageView } from './pdf-page-view';
import {
  citationHref,
  highlightQuotes,
  parseDocumentsView,
  reviewQueueOrder,
  type DocumentFindingItem,
  type DocumentListItem,
  type DocumentPageView,
} from '../../../documents/_lib/view';

const deal = (dealId: string) => `/v1/deals/${encodeURIComponent(dealId)}`;

interface AiStatus {
  enabled: boolean;
  provider: string;
  region: string | null;
  routes: { alias: string; modelId: string; label: string }[];
}

/**
 * Document review: page on the left, AI drafts and decisions on the right.
 * Every draft shows its model label and prompt version; citation chips open
 * the exact page. Decisions are made through the review API by a named human.
 */
export default async function DocumentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getI18n();
  const c = t.m.documents;
  const p = c.page;
  const search = await searchParams;
  const view = parseDocumentsView({ ...search, dealId: (await params).dealId });
  // The library and the review queue page in the database (T-126), each with its own position in the URL.
  const library = libraryQuery(search);
  const docsAt = readPage(search, 'docs');
  const queueAt = readPage(search, 'queue');
  const setsAt = readPage(search, 'sets');
  const invitesAt = readPage(search, 'invites');
  const decidedTab = search['queue'] === 'decided';
  if (!view.dealId) {
    return (
      <div className="flex max-w-6xl flex-col gap-6">
        <EmptyState
          title={p.chooseTitle}
          description={p.chooseDescription}
        />
      </div>
    );
  }
  const dealId = view.dealId;
  const outcomeParam = (await searchParams)['outcome'];
  const outcome = typeof outcomeParam === 'string' ? outcomeParam : undefined;
  const drafted = outcome?.match(/^ok-drafted-(\d+)$/)?.[1];
  const [documents, findings, page, viewer, ai, intake, sources, requests, pact] = await Promise.all([
    apiGet<Page<DocumentListItem & { findings: number; pending: number }>>(`${deal(dealId)}/documents?${[library.api, pageApiQuery(docsAt)].filter(Boolean).join('&')}`),
    apiGet<Page<DocumentFindingItem & { documentName: string }>>(`${deal(dealId)}/document-findings?decided=${decidedTab}${docsQuery(pageApiQuery(queueAt))}`),
    view.documentId
      ? apiGet<DocumentPageView>(
          `${deal(dealId)}/documents/${encodeURIComponent(view.documentId)}/pages/${view.page}`,
        )
      : Promise.resolve(null),
    dealViewer(dealId),
    apiGet<AiStatus>('/v1/ai/status'),
    apiGet<IntakeView>(`${deal(dealId)}/intake`),
    apiGet<SourcesView>(`${deal(dealId)}/document-sources`),
    apiGet<{ items: DocumentRequestView[] }>(`${deal(dealId)}/document-requests`),
    dealsApi.get(dealId),
  ]);
  // The open document, wherever it sits in the library's pages.
  const [opened, provenance, rinseSets, prepInvites] = await Promise.all([
    view.documentId ? apiGet<DocumentListItem>(`${deal(dealId)}/documents/${encodeURIComponent(view.documentId)}`) : null,
    // Where it came from, when it arrived in a set finished in Pactlab Rinse (T-178d).
    view.documentId ? apiGet<{ items: DocumentProvenanceView[] }>(`${deal(dealId)}/document-provenance?documentId=${encodeURIComponent(view.documentId)}`) : null,
    apiGet<Page<RinseSetView>>(`${deal(dealId)}/rinse-sets?${pageApiQuery(setsAt)}`),
    // Prep invites for Pactlab Rinse preparers (T-178b): the pact's own side only.
    sources.kind === 'ok' && !sources.data.seller ? apiGet<Page<PrepInviteView>>(`${deal(dealId)}/rinse/prep-invites?${pageApiQuery(invitesAt)}`) : null,
  ]);
  const hasSeller = viewer.members.some((member) => member.role === 'TARGET_CONTRIBUTOR' && member.status === 'ACTIVE');
  const categoryLabels = intake.kind === 'ok' ? Object.fromEntries(intake.data.categories.map((category) => [category.id, category.label])) : {};
  const aiOn = ai.kind === 'ok' && ai.data.enabled;
  const balanced = ai.kind === 'ok' ? ai.data.routes.find((route) => route.alias === 'balanced') : undefined;
  const writer = can.draft(viewer.role);
  const reviewer = can.review(viewer.role);
  const queue = findings.kind === 'ok' ? reviewQueueOrder(findings.data.items) : [];
  const quotesOnPage = queue.flatMap((finding) =>
    finding.citations
      .filter((c) => c.documentId === view.documentId && c.pageNumber === view.page)
      .map((c) => c.quote),
  );
  const openDocument = opened?.kind === 'ok' ? opened.data : undefined;
  const isPdf = openDocument?.contentType === 'application/pdf' && openDocument.status === 'AVAILABLE';
  // Every cited page in review order, to step through the queue's quotes beside the original.
  const citedPages = [...new Map(queue.flatMap((finding) => finding.citations.map((c) => [`${c.documentId}:${c.pageNumber}`, c] as const))).values()];
  const citedAt = citedPages.findIndex((c) => c.documentId === view.documentId && c.pageNumber === view.page);
  const previousCited = citedAt > 0 ? citedPages[citedAt - 1] : undefined;
  const nextCited = citedAt === -1 ? citedPages[0] : citedPages[citedAt + 1];
  const names = new Map<string, string>(queue.flatMap((finding) => (finding.documentName ? [[finding.documentId, finding.documentName] as const] : [])));
  if (openDocument) names.set(openDocument.id, openDocument.fileName);
  const documentName = (id: string) => names.get(id) ?? p.anotherDocument;

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold tracking-tight">{p.title}</h2>
        <p className="text-sm text-muted-foreground">
          <Glossed text={p.description} />
        </p>
        <div className="mt-1">
          {aiOn ? (
            <AiBadge>
              <span title={balanced?.modelId}>
                {t.fill(p.aiOn, { model: balanced?.label ?? 'Claude', region: ai.kind === 'ok' && ai.data.region ? t.fill(p.aiRegion, { region: ai.data.region }) : '' })}
              </span>
            </AiBadge>
          ) : (
            <AiBadge className="border-border bg-muted text-muted-foreground">{p.aiOff}</AiBadge>
          )}
        </div>
      </div>

      <OutcomeBanner
        outcome={drafted !== undefined ? 'ok-drafted' : outcome}
        messages={{
          ...p.outcomes,
          // With AI configured, an unknown failure is a failed call, not "AI is off".
          ...(aiOn ? { 'ai-off': AI_UNAVAILABLE['ai-failed'] } : {}),
          'ai-access': AI_UNAVAILABLE['ai-access'],
          'ai-throttled': AI_UNAVAILABLE['ai-throttled'],
          'ai-delayed': AI_UNAVAILABLE['ai-delayed'],
          'ai-failed': AI_UNAVAILABLE['ai-failed'],
          'ai-not-approved': AI_UNAVAILABLE['ai-not-approved'],
          'ok-drafted': t.fill(p.drafted, { count: drafted ?? 0 }) }}
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{viewer.role === 'TARGET_CONTRIBUTOR' ? p.shareTitle : p.uploadTitle}</CardTitle>
          </CardHeader>
          <CardContent>
            <DocumentUploader
              dealId={dealId}
              aiOn={aiOn}
              shareLabel={viewer.role === 'TARGET_CONTRIBUTOR' || viewer.role === 'BIDDER' ? null : pact.kind === 'ok' && pact.data.initiatedBy === 'SELLER' ? p.shareWithBidders : p.shareWithSeller}
              copy={c.uploader}
              fileDrop={t.m.common.fileDrop}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{p.askTitle}</CardTitle>
          </CardHeader>
          <CardContent>
            <AskBox copy={c.ask} dealId={dealId} choices={documents.kind === 'ok' ? documents.data.items.map((item) => ({ id: item.id, fileName: item.fileName })) : []} />
          </CardContent>
        </Card>
      </div>

      {requests.kind === 'ok' && requests.data.items.some((request) => request.status === 'OPEN') ? (
        <Card>
          <CardContent className="pt-6">
            <RequestsCard copy={c.requests} dealId={dealId} requests={requests.data.items} buyer={writer && viewer.role !== 'TARGET_CONTRIBUTOR'} />
          </CardContent>
        </Card>
      ) : null}

      {sources.kind === 'ok' ? (
        <Card id="data-room">
          <CardHeader>
            <CardTitle className="text-base">{sources.data.seller ? p.driveFolders : p.dataRoom}</CardTitle>
          </CardHeader>
          <CardContent>
            <SourcesPanel copy={c.sourcesPanel} folderCopy={c.folder} dealId={dealId} sources={sources.data} aiOn={aiOn} justConnected={typeof search['source'] === 'string' ? search['source'] : null} />
          </CardContent>
        </Card>
      ) : null}

      {sources.kind === 'ok' && (writer || sources.data.seller) ? (
        <Card id="rinse">
          <CardHeader>
            <CardTitle className="text-base">{p.rinseTitle}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            {rinseSets.kind === 'ok' ? (
              <div className="flex flex-col gap-2">
                <RinseSets dealId={dealId} sets={rinseSets.data.items} t={t} />
                <Pager label={p.rinsedPages} base={`/deals/${dealId}/documents`} links={pagerLinks({ ...rinseSets.data, itemCount: rinseSets.data.items.length }, setsAt, keepParams(search), 'sets')} />
              </div>
            ) : (
              <ApiState result={rinseSets} />
            )}
            <RinseImport dealId={dealId} seller={sources.data.seller ?? false} copy={c.rinseImport} panelCopy={c.sourcesPanel} fileDrop={t.m.common.fileDrop} />
            {writer && prepInvites?.kind === 'ok' ? (
              <div className="flex flex-col gap-2 border-t border-border pt-4">
                <h3 className="text-sm font-semibold">{p.preparers}</h3>
                <PrepInvites dealId={dealId} invites={prepInvites.data.items} copy={c.prep} />
                <Pager label={p.prepPages} base={`/deals/${dealId}/documents`} links={pagerLinks({ ...prepInvites.data, itemCount: prepInvites.data.items.length }, invitesAt, keepParams(search), 'invites')} />
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {intake.kind === 'ok' ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{p.intake}</CardTitle>
          </CardHeader>
          <CardContent>
            <IntakePanel copy={c.intake} dealId={dealId} intake={intake.data} writer={writer} aiOn={aiOn} hasSeller={hasSeller} />
          </CardContent>
        </Card>
      ) : null}

      {documents.kind !== 'ok' ? (
        <ApiState result={documents} />
      ) : documents.data.total === 0 && !library.filtered ? (
        <EmptyState
          title={p.noDocsTitle}
          description={p.noDocsDescription}
        />
      ) : (
        <div className="flex flex-col gap-2">
          {/* T-103: while a file is checked for malware (usually seconds), the page refreshes itself until it is ready or refused. */}
          {documents.data.items.some((row) => row.status === 'SCANNING') ? <Pending label={c.library.malware.checking} slow={c.library.malware.slow} slowAfterMs={120_000} /> : null}
          <DocumentLibrary
            copy={c.library}
            dealId={dealId}
            openId={view.documentId}
            aiOn={aiOn}
            writer={writer}
            categoryLabels={categoryLabels}
            rows={documents.data.items}
            total={documents.data.total}
            filters={library.filters}
            params={keepParams(search)}
          />
          <Pager label={p.docPages} base={`/deals/${dealId}/documents`} links={pagerLinks({ ...documents.data, itemCount: documents.data.items.length }, docsAt, keepParams(search), 'docs')} />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>
              {page?.kind === 'ok'
                ? page.data.fileName
                : p.document}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {provenance?.kind === 'ok' ? <RinseProvenance items={provenance.data.items} t={t} /> : null}
            {page?.kind === 'ok' && writer && openDocument && openDocument.status === 'AVAILABLE' && !openDocument.aiExcluded ? (
              <div className="mb-4">
                {TABLE_TYPES.has(openDocument.contentType) ? (
                  <ReadSpreadsheet copy={c.extraction} dealId={dealId} documentId={openDocument.id} target={importTargetOf(openDocument)} />
                ) : aiOn ? (
                  <ExtractionAssistant copy={c.extraction} key={openDocument.id} dealId={dealId} documentId={openDocument.id} />
                ) : null}
              </div>
            ) : null}
            {page === null ? (
              <EmptyState
                title={p.noPageTitle}
                description={p.noPageDescription}
              />
            ) : page.kind !== 'ok' ? (
              <ApiState result={page} />
            ) : !page.data.available || page.data.text === null ? (
              <EmptyState
                title={p.unavailableTitle}
                description={p.unavailableDescription}
              />
            ) : (
              <>
                <PagePager dealId={dealId} documentId={page.data.documentId} pageNumber={page.data.pageNumber} pageCount={page.data.pageCount} t={t} />
                {citedPages.length > 0 ? (
                  <nav aria-label={p.citedAria} className="mb-3 flex items-center justify-between gap-2 text-sm">
                    {previousCited ? (
                      <Link href={citationHref(dealId, previousCited)} className="hover:underline">
                        {t.fill(p.previousQuoted, { where: previousCited.documentId !== view.documentId ? t.fill(p.whereOther, { name: documentName(previousCited.documentId), page: previousCited.pageNumber }) : t.fill(p.whereSame, { page: previousCited.pageNumber }) })}
                      </Link>
                    ) : (
                      <span />
                    )}
                    <span className="text-xs text-muted-foreground">
                      {citedAt === -1
                        ? t.plural(citedPages.length, p.noneOnPage)
                        : t.fill(p.quotedAt, { at: citedAt + 1, total: citedPages.length, quotes: t.plural(quotesOnPage.length, p.quotes) })}
                    </span>
                    {nextCited ? (
                      <Link href={citationHref(dealId, nextCited)} className="hover:underline">
                        {t.fill(p.nextQuoted, { where: nextCited.documentId !== view.documentId ? t.fill(p.whereOther, { name: documentName(nextCited.documentId), page: nextCited.pageNumber }) : t.fill(p.whereSame, { page: nextCited.pageNumber }) })}
                      </Link>
                    ) : (
                      <span />
                    )}
                  </nav>
                ) : null}
                {isPdf ? (
                  <PdfPageView
                    src={`/deals/${dealId}/documents/${page.data.documentId}/original`}
                    pageNumber={page.data.pageNumber}
                    quotes={quotesOnPage}
                    fileName={page.data.fileName}
                    copy={c.pdf}
                  />
                ) : null}
                {isPdf ? (
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer font-semibold text-indigo-ink">{p.extracted}</summary>
                    <ExtractedText text={page.data.text} quotes={quotesOnPage} />
                  </details>
                ) : (
                  <ExtractedText text={page.data.text} quotes={quotesOnPage} />
                )}
                <div className="mt-4">
                  <PagePager dealId={dealId} documentId={page.data.documentId} pageNumber={page.data.pageNumber} pageCount={page.data.pageCount} t={t} />
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle>{p.queueTitle}</CardTitle>
            <nav aria-label={p.queueTitle} className="flex gap-2 text-sm">
              {([['drafts', p.toReview], ['decided', p.decided]] as const).map(([key, label]) => (
                <Link
                  key={key}
                  href={`/deals/${dealId}/documents?${libraryHref(keepParams(search), { queue: key === 'drafts' ? undefined : key, 'queue.cursor': undefined, 'queue.trail': undefined })}`}
                  aria-current={(key === 'decided') === decidedTab ? 'page' : undefined}
                  className={`rounded-full border px-3 py-1 ${(key === 'decided') === decidedTab ? 'border-indigo-ink bg-muted font-semibold' : 'border-border text-muted-foreground'}`}
                >
                  {label}
                  {key === 'drafts' && !decidedTab && findings.kind === 'ok' ? ` (${findings.data.total})` : ''}
                </Link>
              ))}
            </nav>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {findings.kind !== 'ok' ? (
              <ApiState result={findings} />
            ) : queue.length === 0 && decidedTab ? (
              <EmptyState title={p.nothingDecidedTitle} description={p.nothingDecidedDescription} />
            ) : queue.length === 0 ? (
              <EmptyState
                title={p.nothingTitle}
                description={p.nothingDescription}
              />
            ) : (
              <ReviewQueue copy={c.review} dealId={dealId} findings={queue} reviewer={reviewer} reviewerName={viewer.name(viewer.userId)} openPage={view.documentId ? { documentId: view.documentId, pageNumber: view.page } : null} />
            )}
            {findings.kind === 'ok' ? <Pager label={p.queuePages} base={`/deals/${dealId}/documents`} links={pagerLinks({ ...findings.data, itemCount: queue.length }, queueAt, keepParams(search), 'queue')} /> : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function ExtractedText({ text, quotes }: { text: string; quotes: readonly string[] }) {
  return (
    <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed">
      {highlightQuotes(text, quotes).map((part, index) =>
        part.cited ? (
          <mark key={index} className="rounded bg-sky-100 px-0.5">
            {part.text}
          </mark>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </pre>
  );
}

/** One page concept: "Page X of N" for the open document, with previous and next. */
function PagePager({ dealId, documentId, pageNumber, pageCount, t }: { dealId: string; documentId: string; pageNumber: number; pageCount: number; t: I18n }) {
  return (
    <nav aria-label={t.m.documents.page.pagesAria} className="mb-3 flex items-center justify-between gap-2 text-sm">
      {pageNumber > 1 ? (
        <Link href={citationHref(dealId, { documentId, pageNumber: pageNumber - 1 })} scroll={false} className="hover:underline">
          {t.m.documents.page.previousPage}
        </Link>
      ) : (
        <span />
      )}
      <span className="font-medium">
        {t.fill(t.m.documents.page.pageOf, { page: pageNumber, count: pageCount })}
      </span>
      {pageNumber < pageCount ? (
        <Link href={citationHref(dealId, { documentId, pageNumber: pageNumber + 1 })} scroll={false} className="hover:underline">
          {t.m.documents.page.nextPage}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

type SearchParams = Record<string, string | string[] | undefined>;
const DOC_SORTS = ['uploaded', 'name', 'pages'] as const;

/** The library's search, type and order from the URL (T-126), and the API query for them. */
function libraryQuery(search: SearchParams) {
  const one = (key: string) => (typeof search[key] === 'string' ? (search[key] as string).trim().slice(0, 200) : '');
  const q = one('q');
  const kind = one('kind');
  const sort = (DOC_SORTS as readonly string[]).includes(one('sort')) ? (one('sort') as (typeof DOC_SORTS)[number]) : 'uploaded';
  const dir = one('dir') === 'desc' ? 'desc' : 'asc';
  const api = new URLSearchParams({ sort, dir, ...(q ? { q } : {}), ...(kind ? { kind } : {}) }).toString();
  return { api, filters: { q, kind: kind || 'ALL', sort, dir } as const, filtered: Boolean(q || kind) };
}

const docsQuery = (query: string) => (query ? `&${query}` : '');
