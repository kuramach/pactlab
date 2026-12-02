import { IMPORT_FILE_ACCEPT } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, FileDrop } from '@pactlab/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getI18n } from '../../../../../../lib/i18n/server';
import { dealsApi } from '../../../_lib/api';
import { Slots } from '../../../_lib/slots';
import { isUuidParam } from '../../../_lib/filters';
import { ApiState } from '../../../_lib/states';
import { GuidanceField } from './_lib/guidance-field';
import { SystemLogo } from './_lib/system-logos';
import { uploadBillingExport } from './actions';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

/** Step 1 of a billing import: which system, which file. */
export default async function BillingUploadPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string }>;
  searchParams: Promise<{ error?: string; target?: string; system?: string }>;
}) {
  const { dealId } = await params;
  const t = await getI18n();
  const c = t.m.sources.upload;
  const ERRORS: Record<string, string> = c.errors;
  // `system` pre-selects the export's format, from Collect's connector list (T-213g).
  const { error, target, system: chosen } = await searchParams;
  if (!isUuidParam(dealId)) notFound();
  const [systems, targets] = await Promise.all([dealsApi.billingSystems(), dealsApi.importTargets(dealId)]);
  const upload = uploadBillingExport.bind(null, dealId);
  // An industry-pack extract (ADR 0010): only a target this deal's pack offers; billing otherwise.
  const pack = target && target !== 'BILLING_INVOICE_LINE' && targets.kind === 'ok' ? targets.data.items.find((item) => item.target === target) : undefined;
  if (target && target !== 'BILLING_INVOICE_LINE' && targets.kind === 'ok' && !pack) notFound();
  if (pack) {
    return (
      <div className="flex max-w-3xl flex-col gap-6">
        <header className="flex flex-col gap-1">
          <Link href={`/deals/${dealId}/sources`} className="text-sm text-muted-foreground hover:underline">
            {c.back}
          </Link>
          <h2 className="text-section font-bold tracking-tight">{t.fill(c.packTitle, { label: t.inText(pack.label) })}</h2>
          <p className="text-sm text-muted-foreground">
            {c.packIntro}
            {pack.people === 'NONE' ? c.noPeople : c.people}
          </p>
        </header>
        <Card>
          <CardContent className="pt-6">
            <form action={upload} className="flex flex-col gap-5">
              {error && ERRORS[error] ? (
                <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
                  {ERRORS[error]}
                </p>
              ) : null}
              <input type="hidden" name="target" value={pack.target} />
              <div className="flex flex-col gap-2 text-sm font-medium">
                <span>{c.chooseFile}</span>
                <FileDrop name="file" accept={IMPORT_FILE_ACCEPT} required formats={['CSV', 'TSV', 'Excel']} hint={c.fileHint} copy={t.m.common.fileDrop} />
              </div>
              <GuidanceField copy={t.m.sources.guidanceField} />
              <p className="text-xs text-muted-foreground">
                <Slots
                  text={t.fill(c.columns, { columns: pack.fields.map((field) => field.name).join(', ') })}
                  slots={{
                    link: (
                      <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(pack.templateCsv)}`} download={pack.fileName} className="text-indigo-ink underline">
                        {c.downloadTemplate}
                      </a>
                    ),
                  }}
                />
              </p>
              <div>
                <Button type="submit">{c.uploadAndMap}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <Link href={`/deals/${dealId}/sources`} className="text-sm text-muted-foreground hover:underline">
          {c.back}
        </Link>
        <h2 className="text-section font-bold tracking-tight">{c.billingTitle}</h2>
        <p className="text-sm text-muted-foreground">{c.billingIntro}</p>
      </header>
      {systems.kind !== 'ok' ? (
        <ApiState result={systems} />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{c.step1}</CardTitle>
            <CardDescription>{c.step1Description}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={upload} className="flex flex-col gap-5">
              {error && ERRORS[error] ? (
                <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
                  {ERRORS[error]}
                </p>
              ) : null}
              <fieldset className="grid gap-2 sm:grid-cols-2">
                <legend className="sr-only">{c.billingSystem}</legend>
                {systems.data.items.map((system) => (
                  <label key={system.system} className="flex cursor-pointer flex-col gap-1 rounded-lg border border-border p-3 text-sm has-[:checked]:border-indigo-ink has-[:checked]:bg-muted">
                    <span className="flex items-center justify-between gap-2 font-medium">
                      <span className="flex items-center gap-2">
                        <input type="radio" name="system" value={system.system} defaultChecked={system.system === chosen} required />
                        <SystemLogo system={system.system} label={system.label} />
                        {system.label}
                      </span>
                      {system.verified ? <Badge variant="calculation">{c.verifiedLayout}</Badge> : <Badge>{c.suggestedMapping}</Badge>}
                    </span>
                    <span className="text-muted-foreground">{system.exportHint}</span>
                  </label>
                ))}
              </fieldset>
              <div className="flex flex-col gap-2 text-sm font-medium">
                <span>{c.step2}</span>
                <FileDrop name="file" accept={IMPORT_FILE_ACCEPT} required formats={['CSV', 'TSV', 'Excel']} hint={c.fileHint} copy={t.m.common.fileDrop} />
              </div>
              <GuidanceField copy={t.m.sources.guidanceField} />
              <p className="text-xs text-muted-foreground">
                <Slots
                  text={c.stored}
                  slots={{
                    link: (
                      <a href="/billing-template.csv" className="text-indigo-ink underline">
                        {c.standardTemplate}
                      </a>
                    ),
                  }}
                />
              </p>
              <div>
                <Button type="submit">{c.uploadAndMap}</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
