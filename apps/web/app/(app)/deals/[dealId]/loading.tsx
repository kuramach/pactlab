import { PageSkeleton } from '@pactlab/ui';
import { getI18n } from '../../../../lib/i18n/server';

/** While one of the pact's sections loads, under the header and tabs that stay on screen (T-213f). */
export default async function Loading() {
  const t = await getI18n();
  return <PageSkeleton label={t.m.common.loading.section} />;
}
