import { PageSkeleton } from '@pactlab/ui';
import { getI18n } from '../../../../../lib/i18n/server';

/** While the findings register loads: its table in grey (T-213f). */
export default async function Loading() {
  const t = await getI18n();
  return <PageSkeleton label={t.m.common.loading.findings} shape="table" rows={8} />;
}
