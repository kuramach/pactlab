import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { cookies } from 'next/headers';
import { getI18n } from '../../../lib/i18n/server';
import { apiGet } from '../deals/_lib/api';
import { enterPartnerCode } from './partner-code-actions';

/**
 * Settings → Partner code (T-093 Part 1): a customer enters their partner's code (pre-filled from the referral
 * link) before paying; the first valid tag wins. No program figure is shown here.
 */
export async function PartnerCodeCard({ outcome }: { outcome?: string }) {
  const t = await getI18n();
  const words = t.m.reseller.customerCode;
  const result = await apiGet<{ tagged: boolean; partner: string | null; discount: { percent: string; months: number } | null }>('/v1/billing/partner');
  if (result.kind !== 'ok') return null;
  const prefill = (await cookies()).get('pactlab_partner')?.value ?? '';
  const message = outcome && outcome in words.outcomes ? words.outcomes[outcome as keyof typeof words.outcomes] : null;
  return (
    <Card id="partner-code">
      <CardHeader>
        <CardTitle>{words.title}</CardTitle>
        <CardDescription>{words.body}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {message ? <p role="status">{message}</p> : null}
        {result.data.partner ? <p>{t.fill(words.tagged, { partner: result.data.partner })}</p> : null}
        {result.data.discount ? <p>{words.discount}</p> : null}
        {!result.data.tagged ? (
          <form action={enterPartnerCode} className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 font-medium">
              {words.label}
              <input name="code" defaultValue={prefill} required maxLength={17} className="rounded-md border border-border px-2 py-1.5 font-mono font-normal uppercase" />
            </label>
            <Button size="sm" type="submit">{words.submit}</Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
