import { PageSkeleton } from '@pactlab/ui';
import { getI18n } from '../../../lib/i18n/server';

/** While a pact (its header and tabs) or the pacts list loads: the pact's shape in grey, never a frozen page (T-213f). */
export default async function Loading() {
  const t = await getI18n();
  return <PageSkeleton label={t.m.common.loading.pact} shape="pact" />;
}
