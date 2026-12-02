import { Badge, Card, CardContent, EmptyState, Button, DataTable, THead, Tr, Th, TBody, Td } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { dealsApi } from '../../_lib/api';
import { EvidencePagerNav } from '../../_lib/evidence-pager';
import { evidenceApiQuery, evidencePager, evidenceQuery, isUuidParam, parseEvidenceFilters } from '../../_lib/filters';
import { withReturn } from '../../_lib/return-to';
import { getI18n } from '../../../../../lib/i18n/server';
import { ApiState } from '../../_lib/states';

export default async function EvidenceBrowserPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getI18n();
  const c = t.m.evidence;
  const { dealId } = await params;
  if (!isUuidParam(dealId)) notFound();
  const filters = parseEvidenceFilters(await searchParams);
  const result = await dealsApi.evidence(dealId, evidenceApiQuery(filters));
  const pager =
    result.kind === 'ok'
      ? evidencePager(filters, { itemCount: result.data.items.length, total: result.data.total, limit: result.data.limit, nextCursor: result.data.nextCursor })
      : null;
  const base = `/deals/${dealId}/evidence`;
  // A record opened here returns to this exact page: same filters, same position.
  const currentQuery = evidenceQuery(filters);
  const here = currentQuery ? `${base}?${currentQuery}` : base;

  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-section font-bold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">
          {c.intro}
        </p>
      </div>

      <form
        method="get"
        className="flex flex-wrap items-end gap-3 text-sm"
        aria-label={c.filter.aria}
      >
        <label className="flex flex-col gap-1">
          <span className="text-muted-foreground">{c.filter.type}</span>
          <select
            name="type"
            defaultValue={filters.type ?? ''}
            className="rounded-md border border-border bg-background px-2 py-1"
          >
            <option value="">{c.filter.allTypes}</option>
            {(result.kind === 'ok' ? result.data.types : []).map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted-foreground">{c.filter.visibility}</span>
          <select
            name="visibility"
            defaultValue={filters.visibility ?? ''}
            className="rounded-md border border-border bg-background px-2 py-1"
          >
            <option value="">{c.filter.any}</option>
            <option value="BUYER_ONLY">{c.filter.buyerOnly}</option>
            <option value="SHARED">{c.filter.shared}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted-foreground">{c.filter.recordId}</span>
          <input
            name="recordId"
            defaultValue={filters.recordId ?? ''}
            className="rounded-md border border-border bg-background px-2 py-1"
          />
        </label>
        <Button variant="outline" size="sm" type="submit">
          {c.filter.apply}
        </Button>
      </form>

      {result.kind !== 'ok' ? (
        <ApiState result={result} />
      ) : result.data.items.length === 0 ? (
        <EmptyState
          title={c.empty.title}
          description={c.empty.description}
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <p className="border-b border-border px-4 py-2 text-sm font-medium" data-numeric>
              {pager?.totalLabel}
            </p>
            <DataTable label={c.title}>
              <THead>
                <Tr>
                  <Th>{c.table.sourceRecord}</Th>
                  <Th>{c.table.type}</Th>
                  <Th>{c.table.source}</Th>
                  <Th>{c.table.trust}</Th>
                  <Th>{c.table.observed}</Th>
                  <Th>{c.table.visibility}</Th>
                </Tr>
              </THead>
              <TBody>
                {result.data.items.map((item) => (
                  <Tr key={item.id}>
                    <Td className="font-mono">
                      <Link
                        href={withReturn(`/deals/${dealId}/evidence/${item.id}`, here)}
                        className="hover:underline"
                      >
                        {item.sourceRecordId}
                      </Link>
                    </Td>
                    <Td>
                      <Badge variant="evidence">{item.evidenceType}</Badge>
                    </Td>
                    <Td>{item.sourceSystem}</Td>
                    <Td>
                      {/* The record's level on the trust ladder (T-200), in the words the connections and verified-sources screens use. */}
                      <Badge variant="evidence">{t.m.connectionsOverview.trust[item.trustLevel]}</Badge>
                    </Td>
                    <Td>{(item.observedAt ? t.date(item.observedAt) : '—')}</Td>
                    <Td>
                      {item.visibility === 'SHARED' ? c.table.sharedShort : c.filter.buyerOnly}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </DataTable>
          </CardContent>
        </Card>
      )}
      {pager ? <EvidencePagerNav pager={pager} base={base} /> : null}
    </div>
  );
}
