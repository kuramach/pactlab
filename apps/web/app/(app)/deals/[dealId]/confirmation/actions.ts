'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { apiSend } from '../../_lib/api';

/** Buyer protection at close (T-197). The API re-checks every role and the item; these only shape the request. */
const uuid = z.uuid();
const back = (dealId: string, outcome: string): never => redirect(`/deals/${dealId}/confirmation?outcome=${outcome}`);
const outcomeOf = (result: { kind: string; code?: string }, ok: string) => (result.kind === 'ok' ? ok : result.code ? `error-${result.code}` : result.kind);
const guard = (dealId: string) => {
  if (!uuid.safeParse(dealId).success) redirect('/deals');
};
const itemKey = z.string().trim().min(3).max(300);

export async function runConfirmation(dealId: string): Promise<void> {
  guard(dealId);
  back(dealId, outcomeOf(await apiSend('POST', `/v1/deals/${dealId}/confirmation/run`, {}), 'ok-run'));
}

export async function waiveItem(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const parsed = z.object({ itemKey, reason: z.string().trim().min(10).max(1000) }).safeParse({ itemKey: formData.get('itemKey'), reason: formData.get('reason') });
  if (!parsed.success) return back(dealId, 'invalid-reason');
  back(dealId, outcomeOf(await apiSend('POST', `/v1/deals/${dealId}/confirmation/waivers`, parsed.data), 'ok-waived'));
}

export async function withdrawWaiver(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const parsed = itemKey.safeParse(formData.get('itemKey'));
  if (!parsed.success) return back(dealId, 'conflict');
  back(dealId, outcomeOf(await apiSend('POST', `/v1/deals/${dealId}/confirmation/waivers/withdraw`, { itemKey: parsed.data }), 'ok-withdrawn'));
}
