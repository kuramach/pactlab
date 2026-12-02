import { Badge } from '@pactlab/ui';
import { IMPORT_TARGET_DEFINITIONS, formatNumber } from '@pactlab/domain';
import Link from 'next/link';
import type { I18n } from '../../../../lib/i18n';
import type { UploadRecordView } from './api';

const UPLOAD_STATUS = {
  UPLOADED: { variant: 'draft' },
  IMPORTED: { variant: 'reviewed' },
  WITHDRAWN: { variant: 'danger' },
  PURGED: { variant: 'neutral' },
  REJECTED: { variant: 'danger' },
} as const;

/**
 * A pact's imports, one row each: the file (opening its import), what it is imported as, its rows and status.
 * Collect lists every import with it; Review lists those still waiting for a person (T-213g2).
 */
export function ImportList({ uploads, dealId, t }: { uploads: readonly UploadRecordView[]; dealId: string; t: I18n }) {
  const c = t.m.sources.page;
  return (
    <ul className="divide-y divide-border text-sm">
      {uploads.map((upload) => (
        <li key={upload.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
          <Link href={`/deals/${dealId}/sources/upload/${upload.id}`} className="font-medium hover:underline">
            {upload.fileName}
          </Link>
          <span className="text-muted-foreground">{t.fill(c.importRow, { label: IMPORT_TARGET_DEFINITIONS[upload.target].label, count: formatNumber(upload.rowCount) })}</span>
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
  );
}
