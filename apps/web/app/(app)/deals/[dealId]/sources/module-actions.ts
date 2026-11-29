'use server';

import { PACK_MODULE_IDS } from '@pactlab/domain';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { apiSend } from '../../_lib/api';

/** Switch a pack module on or off for this pact (T-199); the API checks who may and audits the change. */
export async function setPackModules(dealId: string, formData: FormData): Promise<void> {
  const modules = z.array(z.enum(PACK_MODULE_IDS)).safeParse(formData.getAll('module').filter((value) => value !== ''));
  if (!z.uuid().safeParse(dealId).success || !modules.success) redirect('/deals');
  await apiSend('PUT', `/v1/deals/${encodeURIComponent(dealId)}/pack-modules`, { modules: modules.data });
  redirect(`/deals/${dealId}/sources`);
}
