'use server';

import { orgLensDefaultParamsSchema } from '@pactlab/contracts';
import { redirect } from 'next/navigation';
import { apiSend } from '../deals/_lib/api';

/** Set the organization's default for one lens of one company type (T-218). Owners and admins; the API decides and audits. */
export async function setOrgLensDefault(companyType: string, lensId: string, enabled: boolean): Promise<void> {
  const params = orgLensDefaultParamsSchema.safeParse({ companyType, lensId });
  if (!params.success) redirect('/settings/organization#lenses');
  const result = await apiSend('PUT', `/v1/organization/lenses/${encodeURIComponent(params.data.companyType)}/${encodeURIComponent(params.data.lensId)}`, { enabled });
  redirect(`/settings/organization${result.kind === 'ok' ? '' : '?lenses=failed'}#lenses`);
}
