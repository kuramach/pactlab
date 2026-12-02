'use server';

import { partnerCodeSchema } from '@pactlab/contracts';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { apiSend } from '../deals/_lib/api';

/** Enter a partner's code (T-093): the API decides the tag; the card says what happened. */
export async function enterPartnerCode(formData: FormData): Promise<void> {
  const parsed = partnerCodeSchema.safeParse({ code: formData.get('code') });
  const result = parsed.success ? await apiSend<{ outcome: string }>('POST', '/v1/billing/partner', parsed.data) : null;
  revalidatePath('/settings/billing');
  redirect(`/settings/billing?partner=${encodeURIComponent(result?.kind === 'ok' ? result.data.outcome : 'NONE')}#partner-code`);
}
