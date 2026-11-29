import { IMPORT_TARGET_DEFINITIONS, formatNumber } from '@pactlab/domain';
import { Badge } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getI18n } from '../../../../../../../lib/i18n/server';
import { metricsApi } from '../../../../../metrics/_lib/api';
import { apiGet, dealsApi } from '../../../../_lib/api';
import { can, dealViewer } from '../../../../_lib/viewer';
import type { DocumentRequestView } from '../../../documents/requests-card';
import { isUuidParam } from '../../../../_lib/filters';
import { ApiState } from '../../../../_lib/states';
import { MappingEditor } from './mapping-editor';
import { ImportResults, shownMetrics } from './results';
import { ImportHistory, withdrawalFailure, WithdrawnPanel, WithdrawPanel } from './withdrawal';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

const number = { format: (value: number | bigint) => formatNumber(value) };

/** Steps 2–3 of an import — billing or a pack extract (ADR 0010): map, check, import. */
export default async function MapUploadPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string; uploadId: string }>;
  searchParams: Promise<{ withdrawn?: string; voided?: string; findings?: string; runs?: string; withdraw?: string; reimport?: string; delete?: string; imported?: string; checked?: string }>;
}) {
  const { dealId, uploadId } = await params;
  const t = await getI18n();
  const c = t.m.sources.detail;
  const query = await searchParams;
  if (!isUuidParam(dealId) || !isUuidParam(uploadId)) notFound();
  const upload = await dealsApi.upload(dealId, uploadId);
  // Deleting and importing again: whoever imported it, or the deal lead or an analyst (the API decides and says so).
  const canManage = upload.kind === 'ok' && upload.data.canDelete;
  const inChain = upload.kind === 'ok' && (upload.data.status === 'WITHDRAWN' || upload.data.supersedesUploadId !== null);
  const history = canManage && inChain ? await dealsApi.uploadHistory(dealId, uploadId) : null;
  const chain = history?.kind === 'ok' ? history.data.chain : null;
  const failure = withdrawalFailure(query.withdraw ?? query.reimport, t);
  const definition = upload.kind === 'ok' ? IMPORT_TARGET_DEFINITIONS[upload.data.target] : null;
  const billing = !definition || definition.target === 'BILLING_INVOICE_LINE';
  // After an import (and on a deleted one): what it picked up, the metrics it feeds and where it shows (Kumar, 2026-11-25).
  const done = upload.kind === 'ok' && (upload.data.status === 'IMPORTED' || upload.data.status === 'WITHDRAWN') && upload.data.syncRunId !== null;
  const results = done ? await dealsApi.uploadResults(dealId, uploadId) : null;
  const feeds = results?.kind === 'ok' && results.data.status === 'IMPORTED' ? results.data.metrics : null;
  const [subscription, industry] = await Promise.all([feeds === 'SUBSCRIPTION' ? metricsApi.summary(dealId) : null, feeds === 'INDUSTRY' ? metricsApi.pack(dealId) : null]);
  const metricsResult = subscription ?? industry;
  const metricsHidden = metricsResult?.kind === 'forbidden';
  // A figure still missing can be asked of the seller by the buyer team (Kumar, 2026-11-25).
  const [viewer, requests] = feeds === 'INDUSTRY' && !metricsHidden ? await Promise.all([dealViewer(dealId), apiGet<{ items: DocumentRequestView[] }>(`/v1/deals/${dealId}/document-requests`)]) : [null, null];
  const askSeller = viewer !== null && can.draft(viewer.role) && viewer.members.some((member) => member.role === 'TARGET_CONTRIBUTOR' && member.status === 'ACTIVE');
  const requested = new Set(requests?.kind === 'ok' ? requests.data.items.filter((request) => request.status === 'OPEN').flatMap((request) => request.items.filter((item) => !item.received).map((item) => item.id)) : []);
  const picked =
    results?.kind === 'ok' && definition ? (
      <ImportResults
        dealId={dealId}
        uploadId={uploadId}
        definition={definition}
        results={results.data}
        metrics={shownMetrics(results.data, subscription?.kind === 'ok' ? subscription.data : null, industry?.kind === 'ok' ? industry.data : null)}
        metricsHidden={metricsHidden}
        askSeller={askSeller}
        requested={requested}
        canDelete={canManage}
        justImported={query.imported === '1'}
        checked={query.checked === '1'}
        t={t}
      />
    ) : null;

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <Link href={`/deals/${dealId}/sources`} className="text-sm text-muted-foreground hover:underline">
          {c.back}
        </Link>
        <h2 className="text-lg font-semibold tracking-tight">{billing ? c.mapBilling : t.fill(c.mapOther, { label: definition ? t.inText(definition.label) : c.file })}</h2>
        {upload.kind === 'ok' ? (
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="font-medium text-foreground">{upload.data.fileName}</span>
            <span>{t.fill(c.rows, { count: number.format(upload.data.rowCount) })}</span>
            {billing ? (
              <>
                <span>· {upload.data.template.label}</span>
                {upload.data.template.verified ? <Badge variant="calculation">{c.verified}</Badge> : <Badge>{c.suggestedCheck}</Badge>}
              </>
            ) : (
              <>
                <span>{c.standardTemplate}</span>
                <Badge>{c.suggestedCheck}</Badge>
              </>
            )}
            {upload.data.status === 'IMPORTED' ? <Badge variant="reviewed">{c.imported}</Badge> : null}
            {upload.data.status === 'WITHDRAWN' ? <Badge variant="danger">{c.deleted}</Badge> : null}
            {upload.data.supersedesUploadId ? <Badge>{c.reimport}</Badge> : null}
          </p>
        ) : null}
      </header>
      {failure ? (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
          {failure}
        </p>
      ) : null}
      {upload.kind !== 'ok' ? (
        <ApiState result={upload} />
      ) : upload.data.status === 'WITHDRAWN' ? (
        <>
        <WithdrawnPanel
          dealId={dealId}
          uploadId={uploadId}
          chain={chain}
          supersededByUploadId={upload.data.supersededByUploadId}
          canManage={canManage}
          t={t}
          done={query.withdrawn ? { voided: Number(query.voided ?? 0), findings: Number(query.findings ?? 0), runs: Number(query.runs ?? 0) } : null}
        />
        {picked}
        </>
      ) : upload.data.status === 'PURGED' ? (
        <p role="status" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
          {c.cancelled}
        </p>
      ) : (
        <>
        {picked}
        {chain && chain.length > 1 ? <ImportHistory dealId={dealId} chain={chain} current={uploadId} t={t} /> : null}
        {upload.data.status === 'IMPORTED' && canManage ? <WithdrawPanel dealId={dealId} uploadId={uploadId} open={query.delete === '1' || failure !== null} t={t} /> : null}
        {upload.data.status === 'IMPORTED' ? (
          <details className="rounded-md border border-border px-3 py-2 text-sm">
            <summary className="cursor-pointer font-medium">{c.seeHow}</summary>
            <div className="mt-3">
        <MappingEditor
          // A different sheet is a different table: start the mapping afresh.
          key={`${upload.data.sheet ?? 'table'}:${upload.data.headerRow ?? 1}`}
          dealId={dealId}
          uploadId={uploadId}
          header={upload.data.header}
          sample={upload.data.sample}
          suggested={upload.data.suggestedMapping}
          read={upload.data}
          assist={upload.data.assist}
          guidance={upload.data.guidance}
          headerRow={upload.data.headerRow}
          preview={upload.data.preview}
          rowCount={upload.data.rowCount}
          copy={t.m.sources.mapping}
          readingCopy={t.m.sources.reading}
          guidanceCopy={t.m.sources.guidance}
        />
            </div>
          </details>
        ) : (
        <MappingEditor
          // A different sheet is a different table: start the mapping afresh.
          key={`${upload.data.sheet ?? 'table'}:${upload.data.headerRow ?? 1}`}
          dealId={dealId}
          uploadId={uploadId}
          header={upload.data.header}
          sample={upload.data.sample}
          suggested={upload.data.suggestedMapping}
          read={upload.data}
          assist={upload.data.assist}
          guidance={upload.data.guidance}
          headerRow={upload.data.headerRow}
          preview={upload.data.preview}
          rowCount={upload.data.rowCount}
          copy={t.m.sources.mapping}
          readingCopy={t.m.sources.reading}
          guidanceCopy={t.m.sources.guidance}
        />
        )}
        </>
      )}
    </div>
  );
}
