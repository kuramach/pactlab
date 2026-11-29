'use server';

import { redirect } from 'next/navigation';
import { authApi } from '../../../../lib/native-session';

/** Unsubscribe from the guide emails (T-088). */
export async function unsubscribeGuide(token: string): Promise<void> {
  if (!/^[A-Za-z0-9_-]{32,64}$/.test(token)) redirect(`/guides/unsubscribe/${encodeURIComponent(token)}?result=invalid`);
  const done = await authApi('/v1/leads/unsubscribe', { token });
  redirect(`/guides/unsubscribe/${token}?result=${done.status === 200 ? 'ok' : 'invalid'}`);
}
