'use server';

import { redirect } from 'next/navigation';
import { publicEnv } from '../../../lib/env';

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const AMOUNT = /^-?\d{1,15}(\.\d{1,6})?$/;

/**
 * The counterparty's answer (T-200h), signed out: the token in the link is the only key, and the API takes an
 * answer once, until the request expires. Nothing here decides anything; the API validates every field again.
 */
export async function answerConfirmation(token: string, formData: FormData): Promise<void> {
  if (!TOKEN.test(token)) redirect('/confirm/invalid');
  const answer = formData.get('answer');
  const note = typeof formData.get('note') === 'string' ? (formData.get('note') as string).trim().slice(0, 1000) : '';
  const amount = typeof formData.get('amount') === 'string' ? (formData.get('amount') as string).trim().replaceAll(/[\s,]/g, '') : '';
  if (answer !== 'AGREED' && answer !== 'DISAGREED' && answer !== 'DECLINED') redirect(`/confirm/${token}?result=incomplete`);
  if (answer === 'DISAGREED' && !AMOUNT.test(amount)) redirect(`/confirm/${token}?result=incomplete`);
  const body = { answer, ...(answer === 'DISAGREED' ? { amount } : {}), ...(note ? { note } : {}) };
  const response = await fetch(new URL(`/v1/public/third-party-confirmations/${token}`, publicEnv().NEXT_PUBLIC_API_ORIGIN), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  redirect(`/confirm/${token}?result=${response.ok ? 'ok' : 'closed'}`);
}
