'use client';

import { Badge, Button } from '@pactlab/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { readerDate, UTC_CLOCK, type ReaderClock } from '../../../../../lib/i18n/dates';
import { documents } from '../../../../../messages/en/documents';
import { fill } from '@pactlab/ui';
import { closeRequest } from './actions';

export interface DocumentRequestView {
  readonly id: string;
  readonly status: 'OPEN' | 'CLOSED';
  readonly note: string | null;
  readonly createdAt: string;
  readonly items: readonly { readonly id: string; readonly label: string; readonly received: boolean }[];
}

/**
 * Requests for missing inputs (T-098), seen by both sides of the pact. The
 * seller uploads here; each item ticks off once their file is filed under it.
 */
export function RequestsCard({ dealId, requests, buyer, copy = documents.requests, clock = UTC_CLOCK }: { dealId: string; requests: readonly DocumentRequestView[]; buyer: boolean; copy?: typeof documents.requests; clock?: ReaderClock }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const open = requests.filter((request) => request.status === 'OPEN');
  if (open.length === 0) return null;
  return (
    <section aria-labelledby="requests" className="flex flex-col gap-2 text-sm">
      <h3 id="requests" className="font-semibold">
        {buyer ? copy.fromSeller : copy.asked}
      </h3>
      {open.map((request) => {
        const received = request.items.filter((item) => item.received).length;
        return (
          <div key={request.id} className="flex flex-col gap-2 rounded-md border border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {fill(copy.sent, { date: readerDate(request.createdAt, clock), received, total: request.items.length })}
              </span>
              {buyer ? (
                <Button variant="link" size="sm"
                  type="button"
                  onClick={() =>
                    void closeRequest(dealId, request.id).then((result) => {
                      if (result.kind === 'error') setError(result.message);
                      else router.refresh();
                    })
                  }
                >
                  {copy.close}
                </Button>
              ) : null}
            </div>
            {request.note ? <p>{request.note}</p> : null}
            <ul className="flex flex-col gap-1">
              {request.items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2">
                  <span>{item.label}</span>
                  <Badge variant={item.received ? 'reviewed' : 'draft'}>{item.received ? copy.received : copy.waiting}</Badge>
                </li>
              ))}
            </ul>
            {!buyer ? <p className="text-xs text-muted-foreground">{copy.uploadNote}</p> : null}
          </div>
        );
      })}
      {error ? <p className="text-xs text-red-700">{error}</p> : null}
    </section>
  );
}
