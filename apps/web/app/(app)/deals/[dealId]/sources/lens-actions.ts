'use server';

import { dealLensOverrideBodySchema, lensIdSchema } from '@pactlab/contracts';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { apiSend } from '../../_lib/api';

/** Switch one lens on or off for this pact (T-218), with the reason the form asks for. The API checks who may and audits it. */
export async function setPactLens(dealId: string, lensId: string, enabled: boolean, formData: FormData): Promise<void> {
  if (!z.uuid().safeParse(dealId).success || !lensIdSchema.safeParse(lensId).success) redirect('/deals');
  const body = dealLensOverrideBodySchema.safeParse({ enabled, reason: formData.get('reason') ?? '' });
  if (!body.success) redirect(`/deals/${dealId}/sources?lens=reason#lenses`);
  const result = await apiSend('PUT', `/v1/deals/${encodeURIComponent(dealId)}/lenses/${encodeURIComponent(lensId)}`, body.data);
  redirect(`/deals/${dealId}/sources${result.kind === 'ok' ? '' : '?lens=failed'}#lenses`);
}
