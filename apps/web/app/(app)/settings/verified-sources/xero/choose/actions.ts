'use server';

import type { XeroConsentResult } from '@pactlab/contracts';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { apiSend } from '../../../../deals/_lib/api';
import { dealOfSigned } from '../signed';

/** The seller's pick among the organisations a Xero grant reaches (T-200j); the API checks the choice is theirs and the organisation is in the grant. */
const back = (choice: string, outcome: string) => {
  const dealId = dealOfSigned(choice);
  return dealId ? `/deals/${dealId}/sources/verified?outcome=${outcome}` : '/deals';
};

export async function chooseOrganisation(choice: string, formData: FormData): Promise<void> {
  const tenantId = z.uuid().safeParse(formData.get('tenantId'));
  if (!tenantId.success) redirect(back(choice, 'xeroFailed'));
  const result = await apiSend<XeroConsentResult>('POST', '/v1/verified-source-sign-ins/xero/choose', { choice, tenantId: tenantId.data });
  if (result.kind === 'ok' && result.data.kind === 'CONNECTED') redirect(`/deals/${result.data.dealId}/sources/verified?outcome=ok-xeroConnected&source=${result.data.connectionId}`);
  redirect(back(choice, result.kind === 'invalid' && result.code === 'CONSENT_EXPIRED' ? 'xeroExpired' : 'xeroFailed'));
}

export async function cancelChoice(choice: string): Promise<void> {
  await apiSend('POST', '/v1/verified-source-sign-ins/xero/cancel', { choice });
  redirect(back(choice, 'xeroCancelled'));
}
