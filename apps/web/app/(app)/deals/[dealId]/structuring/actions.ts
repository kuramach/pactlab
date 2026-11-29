'use server';

import { ADVISOR_CAPACITIES, STEP_ENTRY_KINDS, STRUCTURING_STEP_KEYS, STRUCTURING_TRACKS } from '@pactlab/domain';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { apiSend } from '../../_lib/api';

/** Seller pre-sale structuring readiness (T-122). The API re-checks every role and value; these only shape the request. */
const uuid = z.uuid();
const track = z.enum(STRUCTURING_TRACKS);
const step = z.string().refine((key) => STRUCTURING_STEP_KEYS.includes(key));
const back = (dealId: string, outcome: string): never => redirect(`/deals/${dealId}/structuring?outcome=${outcome}`);
const outcomeOf = (result: { kind: string; code?: string }, ok: string) => (result.kind === 'ok' ? ok : result.code ? `error-${result.code}` : result.kind);
const guard = (dealId: string) => {
  if (!uuid.safeParse(dealId).success) redirect('/deals');
};
const text = (formData: FormData, name: string) => String(formData.get(name) ?? '').trim();
const MAX = 10 * 1024 * 1024;

/** The fields a step's record holds, read from the form by name; the API validates them. */
const DETAIL_FIELDS = ['principal', 'currency', 'rate', 'afr', 'schedule', 'noteDate', 'trustName', 'trusteeName', 'amount', 'paidOn', 'reference'] as const;

export async function openTrack(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const parsed = track.safeParse(formData.get('track'));
  if (!parsed.success) return back(dealId, 'invalid');
  back(dealId, outcomeOf(await apiSend('POST', `/v1/deals/${dealId}/structuring/tracks/${parsed.data}`, {}), 'ok-opened'));
}

export async function recordEntry(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const parsed = z.object({ track, step, kind: z.enum(STEP_ENTRY_KINDS) }).safeParse({ track: formData.get('track'), step: formData.get('step'), kind: formData.get('kind') });
  if (!parsed.success) return back(dealId, 'invalid');
  const details: Record<string, string> = {};
  for (const field of DETAIL_FIELDS) {
    const value = text(formData, field);
    if (value) details[field] = value;
  }
  const body = { kind: parsed.data.kind, note: text(formData, 'note'), details: Object.keys(details).length > 0 ? details : null };
  back(dealId, outcomeOf(await apiSend('POST', `/v1/deals/${dealId}/structuring/tracks/${parsed.data.track}/steps/${parsed.data.step}/entries`, body), 'ok-recorded'));
}

export async function attachDocument(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const parsed = z.object({ track, step }).safeParse({ track: formData.get('track'), step: formData.get('step') });
  const file = formData.get('file');
  if (!parsed.success || !(file instanceof File) || file.size === 0 || file.size > MAX) return back(dealId, 'invalid');
  const result = await apiSend('POST', `/v1/deals/${dealId}/structuring/tracks/${parsed.data.track}/steps/${parsed.data.step}/documents`, {
    fileName: file.name,
    contentType: 'application/pdf',
    contentBase64: Buffer.from(await file.arrayBuffer()).toString('base64'),
  });
  back(dealId, outcomeOf(result, 'ok-attached'));
}

export async function seatAdvisor(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const parsed = z.object({ userId: uuid, capacity: z.enum(ADVISOR_CAPACITIES) }).safeParse({ userId: formData.get('userId'), capacity: formData.get('capacity') });
  if (!parsed.success) return back(dealId, 'invalid');
  back(dealId, outcomeOf(await apiSend('POST', `/v1/deals/${dealId}/structuring/advisors`, parsed.data), 'ok-seated'));
}

export async function endSeat(dealId: string, advisorId: string): Promise<void> {
  guard(dealId);
  if (!uuid.safeParse(advisorId).success) return back(dealId, 'invalid');
  back(dealId, outcomeOf(await apiSend('POST', `/v1/deals/${dealId}/structuring/advisors/${advisorId}/end`, {}), 'ok-ended'));
}

export async function recordBurnReserve(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const body = { amount: text(formData, 'amount'), currency: text(formData, 'currency'), note: text(formData, 'note') };
  back(dealId, outcomeOf(await apiSend('PUT', `/v1/deals/${dealId}/structuring/burn-reserve`, body), 'ok-burn'));
}
