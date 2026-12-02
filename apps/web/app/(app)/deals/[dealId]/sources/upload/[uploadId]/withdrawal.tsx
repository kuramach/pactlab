import { WITHDRAWAL_CONSEQUENCES, WITHDRAWAL_REASON_MAX, WITHDRAWAL_REASON_MIN, type ImportLineageEntry, formatDateTime, formatNumber } from '@pactlab/domain';
import { Badge, Button, FileDrop } from '@pactlab/ui';
import Link from 'next/link';
import { EN, type I18n } from '../../../../../../../lib/i18n';
import { Slots } from '../../../../_lib/slots';
import { reimportImport, withdrawImport } from '../withdrawal-actions';

const inputClass = 'w-full rounded-md border border-border bg-background px-2 py-1 text-sm';
const when = (iso: string) => formatDateTime(iso, { locale: 'en-GB' }) + ' UTC';
const count = { format: (value: number | bigint) => formatNumber(value) };

/** What failed, in words (T-125): never a code. */
export const withdrawalFailure = (kind: string | undefined, t: I18n = EN) => {
  if (!kind) return null;
  const failures: Record<string, string> = t.m.sources.withdrawal.failures;
  const message = failures[kind] ?? t.m.sources.withdrawal.failures.other;
  return t.fill(message, { min: WITHDRAWAL_REASON_MIN, max: WITHDRAWAL_REASON_MAX });
};

/**
 * Delete (withdraw) an import (T-154): a confirmation that says plainly what happens, and a reason.
 * Shown to whoever imported it, and to the deal lead and analysts (Kumar, 2026-11-25); the API decides.
 * Open when the person came here to delete it.
 */
export function WithdrawPanel({ dealId, uploadId, open = false, t = EN }: { dealId: string; uploadId: string; open?: boolean; t?: I18n }) {
  const c = t.m.sources.withdrawal;
  return (
    <details id="delete" open={open} className="rounded-md border border-border px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium">{c.summary}</summary>
      <form action={withdrawImport.bind(null, dealId, uploadId)} className="mt-3 flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <p className="font-medium">{c.means}</p>
          <ul className="list-disc pl-5 text-muted-foreground">
            {WITHDRAWAL_CONSEQUENCES.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="text-muted-foreground">{c.again}</p>
        </div>
        <label className="flex flex-col gap-1">
          {c.why}
          <textarea name="reason" required minLength={WITHDRAWAL_REASON_MIN} maxLength={WITHDRAWAL_REASON_MAX} rows={2} placeholder={c.reasonPlaceholder} className={inputClass} />
        </label>
        <div>
          <Button type="submit" size="sm" variant="destructive">
            {c.delete}
          </Button>
        </div>
      </form>
    </details>
  );
}

/** A deleted (withdrawn) import: who, when and why; its chain of re-imports; and the way to import it again. */
export function WithdrawnPanel({
  dealId,
  uploadId,
  chain,
  supersededByUploadId,
  canManage,
  done,
  t = EN,
}: {
  dealId: string;
  uploadId: string;
  chain: readonly ImportLineageEntry[] | null;
  supersededByUploadId: string | null;
  canManage: boolean;
  done: { voided: number; findings: number; runs: number } | null;
  t?: I18n;
}) {
  const c = t.m.sources.withdrawal;
  return (
    <section aria-labelledby="withdrawn" className="flex flex-col gap-3">
      {done ? (
        <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {t.fill(c.done, {
            voided: count.format(done.voided),
            tail: done.findings === 0 && done.runs === 0 ? c.nothingBuilt : t.fill(c.builtOn, { findings: count.format(done.findings), runs: count.format(done.runs) }),
          })}
        </p>
      ) : null}
      <h3 id="withdrawn" className="text-base font-semibold">
        {c.heading}
      </h3>
      <p className="text-sm text-muted-foreground">
        {c.explanation}
      </p>
      {chain ? <ImportHistory dealId={dealId} chain={chain} current={uploadId} t={t} /> : null}
      {supersededByUploadId ? (
        <p className="text-sm">
          <Slots
            text={c.reimportedAs}
            slots={{
              link: (
                <Link href={`/deals/${dealId}/sources/upload/${supersededByUploadId}`} className="font-semibold underline">
                  {c.nextVersion}
                </Link>
              ),
            }}
          />
        </p>
      ) : canManage ? (
        <form action={reimportImport.bind(null, dealId, uploadId)} className="flex flex-col gap-2 rounded-md border border-border px-3 py-2 text-sm">
          <p className="font-medium">{c.importAgain}</p>
          <p className="text-muted-foreground">{c.importAgainNote}</p>
          <FileDrop name="file" accept=".csv,.tsv,.txt,.xlsx" compact formats={['CSV', 'TSV', 'Excel']} label={c.correctedFile} copy={t.m.common.fileDrop} />
          <div>
            <Button type="submit" size="sm">
              {c.importAgainButton}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

/** The chain of versions: v1 withdrawn (reason) → v2 active. */
export function ImportHistory({ dealId, chain, current, t = EN }: { dealId: string; chain: readonly ImportLineageEntry[]; current: string; t?: I18n }) {
  const c = t.m.sources.withdrawal;
  return (
    <ol aria-label={c.historyAria} className="flex flex-col gap-2 text-sm">
      {chain.map((entry) => (
        <li key={entry.uploadId} className="flex flex-col gap-0.5 rounded-md border border-border px-3 py-2">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{`v${entry.version}`}</span>
            {entry.uploadId === current ? <span className="font-medium">{entry.fileName}</span> : (
              <Link href={`/deals/${dealId}/sources/upload/${entry.uploadId}`} className="underline">
                {entry.fileName}
              </Link>
            )}
            <Badge variant={entry.status === 'WITHDRAWN' ? 'danger' : entry.status === 'IMPORTED' ? 'reviewed' : 'neutral'}>{c.status[entry.status]}</Badge>
            <span className="text-muted-foreground">{t.fill(c.rowsUploaded, { count: count.format(entry.rowCount), when: when(entry.createdAt) })}</span>
          </span>
          {entry.withdrawal ? (
            <span className="text-muted-foreground">
              {t.fill(c.deletedLine, {
                when: when(entry.withdrawal.withdrawnAt),
                by: entry.withdrawal.withdrawnByName ? t.fill(c.by, { name: entry.withdrawal.withdrawnByName }) : '',
                reason: entry.withdrawal.reason,
                count: count.format(entry.voidedRecords),
              })}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
