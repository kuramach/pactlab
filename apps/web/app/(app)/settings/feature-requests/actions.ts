'use server';

import { replyFeatureRequestSchema } from '@pactlab/contracts';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { apiSend } from '../../deals/_lib/api';

/** Answer the team's question about a request: the answer reopens it. */
export async function replyToFeatureRequest(id: string, formData: FormData): Promise<void> {
  const parsed = replyFeatureRequestSchema.safeParse({ message: formData.get('message') });
  if (!parsed.success || !z.uuid().safeParse(id).success) return;
  await apiSend('POST', `/v1/feature-requests/mine/${id}/reply`, parsed.data);
  revalidatePath('/settings/feature-requests');
}
