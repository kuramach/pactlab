'use client';

import { Badge, Button, FileDrop, type FileDropCopy } from '@pactlab/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { documents } from '../../../../../messages/en/documents';
import { Slots } from '../../_lib/slots';
import { importRinsedArchive, type RinseArchiveResult } from './actions';
import { rinseLines } from './sources-panel';

const MANIFEST_NAME = 'pactlab-manifest.json';

/**
 * Injection path (b), T-178d: a folder finished in Pactlab Rinse, zipped with its manifest and imported
 * once. Every file is checked against the manifest as a connected folder's would be; each outcome is shown.
 */
export function RinseImport({
  dealId,
  seller,
  copy = documents.rinseImport,
  panelCopy = documents.sourcesPanel,
  fileDrop,
}: {
  dealId: string;
  seller: boolean;
  copy?: typeof documents.rinseImport;
  panelCopy?: typeof documents.sourcesPanel;
  fileDrop?: FileDropCopy;
}) {
  const reasons = panelCopy.rinseReasons as Record<string, string>;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RinseArchiveResult | null>(null);
  // Closed until asked for: the page's one file input stays the uploader's.
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Button variant="link" size="sm" className="self-start" type="button" onClick={() => setOpen(true)}>
        {copy.open}
      </Button>
    );
  return (
    <form
      className="flex flex-col gap-3 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setBusy(true);
        void importRinsedArchive(dealId, form).then((next) => {
          setResult(next);
          setBusy(false);
          if (next.kind === 'ok') router.refresh();
        });
      }}
    >
      <p className="text-muted-foreground">
        <Slots text={copy.intro} slots={{ manifest: <code>{MANIFEST_NAME}</code> }} />
      </p>
      <div className="flex flex-col gap-1">
        <span className="font-medium">{copy.zip}</span>
        <FileDrop name="file" accept=".zip,application/zip" required compact formats={['ZIP']} label={copy.zip} copy={fileDrop} />
      </div>
      {seller ? null : (
        <label className="flex items-center gap-2">
          <input type="checkbox" name="shared" /> {copy.share}
        </label>
      )}
      <Button type="submit" className="self-start" disabled={busy}>
        {busy ? copy.importing : copy.import}
      </Button>
      {result?.kind === 'error' ? (
        <p role="alert" className="text-destructive">
          {result.message}
        </p>
      ) : null}
      {result?.kind === 'ok' ? (
        <div className="flex flex-col gap-2" role="status">
          <ul className="flex flex-col gap-1 rounded-md border border-border px-3 py-2 text-xs">
            {rinseLines(result.rinse, panelCopy).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <ul className="flex flex-col divide-y divide-border rounded-md border border-border" aria-label={copy.foundAria}>
            {result.files.map((file) => (
              <li key={file.path} className="flex flex-col gap-1 px-3 py-2">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{file.path}</span>
                  <Badge variant={file.outcome === 'REJECTED' ? 'danger' : 'reviewed'}>{file.outcome === 'SKIPPED' && file.reason && reasons[file.reason] ? copy.handled : panelCopy.outcome[file.outcome]}</Badge>
                </span>
                {file.reason && reasons[file.reason] ? <span className="text-xs text-muted-foreground">{reasons[file.reason]}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </form>
  );
}
