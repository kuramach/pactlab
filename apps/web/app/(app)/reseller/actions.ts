'use server';

import { acceptAgreementSchema, claimResellerSchema, createRegistrationSchema, payoutRequestSchema } from '@pactlab/contracts';
import { redirect } from 'next/navigation';
import { apiSend } from '../deals/_lib/api';

/** The reseller console's actions (T-093). Each goes back to the portal with a one-line outcome. */
const back = (outcome: string): never => redirect(`/reseller?outcome=${encodeURIComponent(outcome)}`);
const outcomeOf = (result: { kind: string; code?: string }) => (result.kind === 'ok' ? 'ok' : (result.code ?? result.kind));

export async function acceptAgreement(formData: FormData): Promise<void> {
  const parsed = acceptAgreementSchema.safeParse({ locale: formData.get('locale'), version: Number(formData.get('version')) });
  if (!parsed.success) back('invalid');
  const result = await apiSend('POST', '/v1/reseller/agreement', parsed.data);
  back(outcomeOf(result));
}

export async function connectPayouts(): Promise<void> {
  const result = await apiSend<{ url: string }>('POST', '/v1/reseller/connect', {});
  if (result.kind === 'ok') redirect(result.data.url);
  back(outcomeOf(result));
}

export async function refreshConnect(): Promise<void> {
  back(outcomeOf(await apiSend('POST', '/v1/reseller/connect/refresh', {})));
}

export async function finishFixtureOnboarding(): Promise<void> {
  back(outcomeOf(await apiSend('POST', '/v1/reseller/connect/fixture-complete', {})));
}

export async function transfer(formData: FormData): Promise<void> {
  const parsed = payoutRequestSchema.safeParse({ currency: formData.get('currency') });
  if (!parsed.success) back('invalid');
  back(outcomeOf(await apiSend('POST', '/v1/reseller/payouts', parsed.data)));
}

export async function registerProspect(formData: FormData): Promise<void> {
  const parsed = createRegistrationSchema.safeParse({ prospectName: formData.get('prospectName'), prospectDomain: formData.get('prospectDomain'), note: formData.get('note') ?? '' });
  if (!parsed.success) back('invalid');
  back(outcomeOf(await apiSend('POST', '/v1/reseller/registrations', parsed.data)));
}

export async function claimPortal(formData: FormData): Promise<void> {
  const parsed = claimResellerSchema.safeParse({ token: formData.get('token') });
  if (!parsed.success) redirect('/reseller/claim?failed=1');
  const result = await apiSend('POST', '/v1/reseller/claim', parsed.data);
  redirect(result.kind === 'ok' ? '/reseller' : '/reseller/claim?failed=1');
}
