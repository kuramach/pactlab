import { PageSkeleton } from '@pactlab/ui';
import { getI18n } from '../../../../../lib/i18n/server';

/** While Documents loads: the library beside the page reader, in grey (T-213f). */
export default async function Loading() {
  const t = await getI18n();
  return <PageSkeleton label={t.m.common.loading.documents} shape="reader" />;
}
