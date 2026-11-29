import { getI18n } from '../../../lib/i18n/server';
import { Pending } from '../../_components/pending';

/** While the website is being read (T-123): the shared wait state, with the brand's own words. */
export async function BrandFetchWait() {
  const c = (await getI18n()).m.appSettings.brand;
  return (
    <Pending
      label={c.reading}
      slow={c.readingSlow}
    />
  );
}
