import type { LeadSummaryView } from '@pactlab/contracts';
import { SEGMENT_LABELS, magnetDocument } from '@pactlab/domain';
import { Badge, buttonVariants, Card, CardContent, CardHeader, CardTitle } from '@pactlab/ui';
import { apiGet } from '../(app)/deals/_lib/api';
import { ApiState } from '../(app)/deals/_lib/states';
import { getI18n } from '../../lib/i18n/server';

const cell = 'px-3 py-2 align-top';

/**
 * Marketing leads in the operator console (T-088): counts only, whether each switch is on, and the CSV the
 * pipeline table imports (operator-only, audited). docs/runbooks/marketing.md turns the switches on.
 */
export async function Leads() {
  const t = await getI18n();
  const c = t.m.marketing.leads;
  const summary = await apiGet<LeadSummaryView>('/v1/admin/leads');
  if (summary.kind !== 'ok') return <ApiState result={summary} />;
  const data = summary.data;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>{c.title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          <p className="flex flex-wrap gap-2">
            <Badge variant={data.capture ? 'reviewed' : 'neutral'}>{data.capture ? c.captureOn : c.captureOff}</Badge>
            <Badge variant={data.nurture ? 'reviewed' : 'neutral'}>{data.nurture ? c.nurtureOn : c.nurtureOff}</Badge>
          </p>
          <dl className="grid grid-cols-3 gap-4">
            <div><dt className="text-muted-foreground">{c.requested}</dt><dd className="text-2xl font-semibold">{data.total}</dd></div>
            <div><dt className="text-muted-foreground">{c.confirmed}</dt><dd className="text-2xl font-semibold">{data.confirmed}</dd></div>
            <div><dt className="text-muted-foreground">{c.unsubscribed}</dt><dd className="text-2xl font-semibold">{data.unsubscribed}</dd></div>
          </dl>
          <a href="/admin/leads.csv" className={`${buttonVariants({ variant: 'outline', size: 'sm' })} self-start`}>
            {c.export}
          </a>
          <p className="text-xs text-muted-foreground">{c.exportNote}</p>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="grid gap-4 p-0 md:grid-cols-3">
          <table className="w-full text-left text-sm" aria-label={c.bySegment}>
            <thead className="text-xs uppercase text-muted-foreground"><tr><th className={cell}>{c.audience}</th><th className={cell}>{c.requested}</th><th className={cell}>{c.confirmed}</th></tr></thead>
            <tbody className="divide-y divide-border">
              {data.bySegment.map((row) => (
                <tr key={row.segment}><td className={cell}>{SEGMENT_LABELS[row.segment]}</td><td className={cell}>{row.leads}</td><td className={cell}>{row.confirmed}</td></tr>
              ))}
            </tbody>
          </table>
          <table className="w-full text-left text-sm" aria-label={c.byMagnet}>
            <thead className="text-xs uppercase text-muted-foreground"><tr><th className={cell}>{c.guide}</th><th className={cell}>{c.requested}</th></tr></thead>
            <tbody className="divide-y divide-border">
              {data.byMagnet.map((row) => (
                <tr key={row.magnet}><td className={cell}>{magnetDocument(row.magnet).title}</td><td className={cell}>{row.leads}</td></tr>
              ))}
            </tbody>
          </table>
          <table className="w-full text-left text-sm" aria-label={c.byStep}>
            <thead className="text-xs uppercase text-muted-foreground"><tr><th className={cell}>{c.emailsSent}</th><th className={cell}>{c.leadsColumn}</th></tr></thead>
            <tbody className="divide-y divide-border">
              {data.byStep.length === 0 ? (
                <tr><td className={cell} colSpan={2}>{c.none}</td></tr>
              ) : (
                data.byStep.map((row) => (
                  <tr key={row.step}><td className={cell}>{t.fill(c.stepOf, { step: String(row.step) })}</td><td className={cell}>{row.leads}</td></tr>
                ))
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
