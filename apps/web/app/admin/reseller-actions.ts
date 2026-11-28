'use server';

import { decideRegistrationSchema, decideResellerApplicationSchema, reassignCustomerSchema, resellerStandingSchema } from '@pactlab/contracts';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { apiSend } from '../(app)/deals/_lib/api';

const uuid = z.uuid();
const back = (outcome: string): never => redirect(`/admin?tab=resellers&outcome=${outcome}`);
const done = (result: { kind: string }, ok: string) => back(result.kind === 'ok' ? ok : `reseller-${result.kind}`);

export async function decideApplication(id: string, formData: FormData): Promise<void> {
  const parsed = decideResellerApplicationSchema.safeParse({ decision: formData.get('decision'), note: formData.get('note') ?? null });
  if (!uuid.safeParse(id).success || !parsed.success) back('reseller-invalid');
  done(await apiSend('POST', `/v1/admin/resellers/applications/${id}/decide`, parsed.data), 'ok-reseller-decided');
}

export async function decideRegistration(id: string, formData: FormData): Promise<void> {
  const parsed = decideRegistrationSchema.safeParse({ approve: formData.get('approve') === 'true' });
  if (!uuid.safeParse(id).success || !parsed.success) back('reseller-invalid');
  done(await apiSend('POST', `/v1/admin/resellers/registrations/${id}/decide`, parsed.data), 'ok-reseller-decided');
}

export async function setStanding(id: string, formData: FormData): Promise<void> {
  const parsed = resellerStandingSchema.safeParse({ standing: formData.get('standing') });
  if (!uuid.safeParse(id).success || !parsed.success) back('reseller-invalid');
  done(await apiSend('POST', `/v1/admin/resellers/${id}/standing`, parsed.data), 'ok-reseller-standing');
}

export async function reassignCustomer(formData: FormData): Promise<void> {
  const parsed = reassignCustomerSchema.safeParse({ customerOrganizationId: formData.get('customer'), toResellerId: formData.get('to'), reason: formData.get('reason') });
  if (!parsed.success) back('reseller-invalid');
  done(await apiSend('POST', '/v1/admin/resellers/reassign', parsed.data), 'ok-reseller-reassigned');
}
