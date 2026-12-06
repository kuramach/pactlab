import { packPreviewEnabled } from '@pactlab/config';
import { selectableCompanyTypes } from '@pactlab/domain';
import { PageHeader } from '@pactlab/ui';
import { redirect } from 'next/navigation';
import { getSessionContext } from '../../../../lib/session';
import { publicEnv } from '../../../../lib/env';
import { apiGet } from '../../deals/_lib/api';
import { getI18n } from '../../../../lib/i18n/server';
import type { OrgLensDefaultsView } from '@pactlab/contracts';
import { PactWizard, type LensDefaults, type PersonaChoice } from './wizard';

// Per-user: reads the session.
export const dynamic = 'force-dynamic';

export default async function StartPactPage() {
  if ((await getSessionContext()).kind !== 'signed-in') redirect('/login');
  const t = await getI18n();
  const c = t.m.pactWizard;
  const persona = await apiGet<{ effective: string; options: PersonaChoice['options'] }>('/v1/organization/persona');
  const personas: PersonaChoice | null = persona.kind === 'ok' ? { defaultPersona: persona.data.effective, options: persona.data.options } : null;
  // The organization's lens defaults (T-218) pre-select the lens step; unreadable, the registry's defaults apply.
  const lenses = await apiGet<OrgLensDefaultsView>('/v1/organization/lenses');
  const lensDefaults: LensDefaults = lenses.kind === 'ok' ? Object.fromEntries(lenses.data.items.flatMap((item) => item.lenses.map((entry) => [`${item.companyType}:${entry.lens.id}`, entry.enabled]))) : {};
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader
        breadcrumbs={[{ href: '/', label: c.home }, { href: '/deals', label: c.myDeals }, { label: c.title }]}
        title={c.title}
        description={c.description}
      />
      {/* Packs launch one at a time: released ones only, or every type in preview (dev, qa), unreleased ones marked. */}
      <PactWizard copy={c} clock={t.clock} personas={personas} lensDefaults={lensDefaults} lensWords={t.m.lenses} companyTypes={selectableCompanyTypes(packPreviewEnabled(publicEnv().NEXT_PUBLIC_APP_ENV, process.env['PACK_PREVIEW'] === 'true' ? 'true' : process.env['PACK_PREVIEW'] === 'false' ? 'false' : undefined))} />
    </div>
  );
}
