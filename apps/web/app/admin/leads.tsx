import type { LeadSummaryView } from '@pactlab/contracts';
import { SEGMENT_LABELS, magnetDocument } from '@pactlab/domain';
import { Badge, buttonVariants, Card, CardContent, CardHeader, CardTitle, DataTable, TBody, Td, TEmpty, Th, THead, Tr } from '@pactlab/ui';
import { apiGet } from '../(app)/deals/_lib/api';
import { ApiState } from '../(app)/deals/_lib/states';
import { getI18n } from '../../lib/i18n/server';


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
          <DataTable label={c.bySegment}>
            <THead><Tr><Th>{c.audience}</Th><Th>{c.requested}</Th><Th>{c.confirmed}</Th></Tr></THead>
            <TBody>
              {data.bySegment.map((row) => (
                <Tr key={row.segment}><Td>{SEGMENT_LABELS[row.segment]}</Td><Td>{row.leads}</Td><Td>{row.confirmed}</Td></Tr>
              ))}
            </TBody>
          </DataTable>
          <DataTable label={c.byMagnet}>
            <THead><Tr><Th>{c.guide}</Th><Th>{c.requested}</Th></Tr></THead>
            <TBody>
              {data.byMagnet.map((row) => (
                <Tr key={row.magnet}><Td>{magnetDocument(row.magnet).title}</Td><Td>{row.leads}</Td></Tr>
              ))}
            </TBody>
          </DataTable>
          <DataTable label={c.byStep}>
            <THead><Tr><Th>{c.emailsSent}</Th><Th>{c.leadsColumn}</Th></Tr></THead>
            <TBody>
              {data.byStep.length === 0 ? (
                <TEmpty columns={2}>{c.none}</TEmpty>
              ) : (
                data.byStep.map((row) => (
                  <Tr key={row.step}><Td>{t.fill(c.stepOf, { step: String(row.step) })}</Td><Td>{row.leads}</Td></Tr>
                ))
              )}
            </TBody>
          </DataTable>
        </CardContent>
      </Card>
    </div>
  );
}
