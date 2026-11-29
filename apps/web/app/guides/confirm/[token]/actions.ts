'use server';

import { redirect } from 'next/navigation';
import { authApi } from '../../../../lib/native-session';

const TOKEN = /^[A-Za-z0-9_-]{32,64}$/;

/** Confirm the address on a guide request; the page then shows the download (T-088). */
export async function confirmGuide(token: string): Promise<void> {
  if (!TOKEN.test(token)) redirect(`/guides/confirm/${encodeURIComponent(token)}?result=invalid`);
  const confirmed = await authApi('/v1/leads/confirm', { token });
  if (confirmed.status !== 200) redirect(`/guides/confirm/${token}?result=invalid`);
  const { downloadUrl } = confirmed.data as { downloadUrl: string };
  redirect(`/guides/confirm/${token}?result=ok&file=${encodeURIComponent(new URL(downloadUrl).pathname)}&site=${encodeURIComponent(new URL(downloadUrl).origin)}`);
}
