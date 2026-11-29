'use server';

import { PACK_SECTIONS, SELLER_MOVE_KINDS, SELLER_POSTURES } from '@pactlab/domain';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { apiSend } from '../../_lib/api';

/** Seller success (T-196). The API re-checks every role and value; these only shape the request. */
const uuid = z.uuid();
const back = (dealId: string, outcome: string): never => redirect(`/deals/${dealId}/seller?outcome=${outcome}`);
const outcomeOf = (result: { kind: string; code?: string }, ok: string) => (result.kind === 'ok' ? ok : result.code ? `error-${result.code}` : result.kind);
const guard = (dealId: string) => {
  if (!uuid.safeParse(dealId).success) redirect('/deals');
};

export async function runGuidance(dealId: string): Promise<void> {
  guard(dealId);
  back(dealId, outcomeOf(await apiSend('POST', `/v1/deals/${dealId}/seller/guidance/run`, {}), 'ok-run'));
}

export async function setPosture(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const parsed = z.enum(SELLER_POSTURES).safeParse(formData.get('posture'));
  if (!parsed.success) return back(dealId, 'invalid');
  back(dealId, outcomeOf(await apiSend('PUT', `/v1/deals/${dealId}/seller/posture`, { posture: parsed.data }), 'ok-posture'));
}

export async function chooseMove(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const parsed = z.enum(SELLER_MOVE_KINDS).safeParse(formData.get('moveKey'));
  if (!parsed.success) return back(dealId, 'invalid');
  back(dealId, outcomeOf(await apiSend('POST', `/v1/deals/${dealId}/seller/position`, { moveKey: parsed.data }), 'ok-position'));
}

export async function draftPack(dealId: string): Promise<void> {
  guard(dealId);
  back(dealId, outcomeOf(await apiSend('POST', `/v1/deals/${dealId}/seller/pack`, {}), 'ok-drafted'));
}

/** Every line's words as shown (unchanged lines stay as they were), removals, and one line of the seller's own. */
export async function editPack(dealId: string, formData: FormData): Promise<void> {
  guard(dealId);
  const expectedVersion = Number(formData.get('expectedVersion'));
  const items: { key: string; text: string }[] = [];
  const removed: string[] = [];
  for (const [name, value] of formData.entries()) {
    if (typeof value !== 'string') continue;
    if (name.startsWith('text:') && value.trim()) items.push({ key: name.slice(5), text: value });
    if (name.startsWith('remove:')) removed.push(name.slice(7));
  }
  const ownText = String(formData.get('ownText') ?? '').trim();
  const section = z.enum(PACK_SECTIONS).safeParse(formData.get('ownSection'));
  const body = { expectedVersion, items: items.filter((item) => !removed.includes(item.key)), removed, added: ownText && section.success ? [{ section: section.data, text: ownText }] : [] };
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) return back(dealId, 'invalid');
  back(dealId, outcomeOf(await apiSend('PUT', `/v1/deals/${dealId}/seller/pack`, body), 'ok-edited'));
}
