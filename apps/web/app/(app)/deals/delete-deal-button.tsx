'use client';

import { Button, fill } from '@pactlab/ui';
import { Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Messages } from '../../../lib/i18n';
import { Rich } from '../developers/_lib/code';
import { deleteDeal } from './delete-actions';

/**
 * Delete a deal (deal lead only). It is one-way: everyone loses access, and
 * stored files are removed except those on legal hold. The lead types the
 * deal's name to confirm.
 */
export function DeleteDealButton({ dealId, dealName, copy }: { dealId: string; dealName: string; copy: Messages['dealsHub']['delete'] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-red-700" type="button" onClick={() => setOpen(true)} aria-label={fill(copy.delete, { name: dealName })}>
        <Trash2 aria-hidden className="h-4 w-4" />
      </Button>
    );
  }
  return (
    <div role="dialog" aria-label={fill(copy.delete, { name: dealName })} className="flex flex-col items-end gap-2 text-left text-xs">
      <p className="max-w-xs">
        <Rich text={fill(copy.confirm, { name: `<strong>${dealName}</strong>` })} />
      </p>
      <input
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        placeholder={copy.typeName}
        aria-label={copy.typeNameToConfirm}
        className="w-56 rounded-md border border-border bg-background px-2 py-1"
      />
      <span className="flex items-center gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={() => { setOpen(false); setTyped(''); setError(null); }}>
          {copy.cancel}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy || typed.trim() !== dealName.trim()}
          className="bg-red-700 text-white hover:bg-red-800"
          onClick={() => {
            setBusy(true);
            void deleteDeal(dealId, typed).then((result) => {
              setBusy(false);
              if (result.kind === 'error') setError(result.message);
              else router.refresh();
            });
          }}
        >
          {busy ? copy.deleting : copy.deleteDeal}
        </Button>
      </span>
      {error ? <span className="text-red-700">{error}</span> : null}
    </div>
  );
}
