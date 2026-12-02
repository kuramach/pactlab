import type { ExamAttemptSummaryView, Page } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, DataTable, TBody, Td, Th, THead, Tr } from '@pactlab/ui';
import { apiGet } from '../(app)/deals/_lib/api';
import { publishExam, setCertification, setTrainingVideo } from './reseller-actions';
import { resellerCopy as copy } from './reseller-copy';
import { getI18n } from '../../lib/i18n/server';

type Search = Record<string, string | string[] | undefined>;
const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

interface Overview {
  published: { version: number; publishedAt: string; matchesRepo: boolean }[];
  available: number[];
  videos: { module: number; video: { provider: string; embedId: string } | null }[];
}
interface CertRow {
  id: string;
  name: string;
  code: string;
  state: string;
  certifiedVersion: number | null;
  certifiedAt: string | null;
  exemptVersion: number | null;
  note: string | null;
  attempts: number;
  lastStatus: string | null;
  lastScore: number | null;
  lastTotal: number | null;
}

/**
 * Certification in the operator console (T-191, Kumar only): exam versions and publishing the next one,
 * the module videos (embed ids only), resellers by state with their scores and attempt history, and revoke,
 * reinstate or exempt with a recorded reason (audited).
 */
export async function ResellerCertification({ search }: { search: Search }) {
  const t = await getI18n();
  const day = (iso: string | null) => (iso ? t.date(iso) : '');
  const state = typeof search['cert'] === 'string' ? search['cert'] : '';
  const historyOf = typeof search['attempts'] === 'string' && /^[0-9a-f-]{36}$/.test(search['attempts']) ? search['attempts'] : null;
  const [overview, rows, history] = await Promise.all([
    apiGet<Overview>('/v1/admin/reseller-certification'),
    apiGet<Page<CertRow>>(`/v1/admin/reseller-certification/resellers?limit=50${state ? `&state=${state}` : ''}`),
    historyOf ? apiGet<{ items: ExamAttemptSummaryView[] }>(`/v1/admin/reseller-certification/resellers/${historyOf}/attempts`) : Promise.resolve(null),
  ]);
  if (overview.kind !== 'ok') return null;
  const next = overview.data.available[0];
  return (
    <Card>
      <CardHeader><CardTitle>{copy.certification}</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4 p-0">
        <section className="flex flex-col gap-2 px-4 text-sm" aria-label={copy.examVersions}>
          <h3 className="font-medium">{copy.examVersions}</h3>
          <DataTable label={copy.examVersionsTable}>
            <THead><Tr>{copy.examVersionColumns.map((column) => <Th key={column}>{column}</Th>)}</Tr></THead>
            <TBody>
              {overview.data.published.map((row) => (
                <Tr key={row.version}>
                  <Td>{row.version}</Td>
                  <Td>{day(row.publishedAt)}</Td>
                  <Td>{row.matchesRepo ? copy.bankMatches : copy.bankMissing}</Td>
                </Tr>
              ))}
            </TBody>
          </DataTable>
          {next ? (
            <form action={publishExam.bind(null, next)} className="flex flex-col gap-1">
              <p>{copy.publishNote}</p>
              <div><Button size="sm" type="submit">{fill(copy.publish, { version: next })}</Button></div>
            </form>
          ) : <p>{copy.nothingToPublish}</p>}
        </section>

        <section className="flex flex-col gap-2 px-4 text-sm" aria-label={copy.videos}>
          <h3 className="font-medium">{copy.videos}</h3>
          {overview.data.videos.map((row) => (
            <form key={row.module} action={setTrainingVideo.bind(null, row.module)} className="flex flex-wrap items-center gap-2">
              <input name="url" type="url" maxLength={300} aria-label={fill(copy.videoLabel, { module: row.module })} placeholder={fill(copy.videoLabel, { module: row.module })} className="w-96 rounded-md border border-border px-2 py-1" />
              <Button size="sm" variant="outline" type="submit">{copy.videoSave}</Button>
              {row.video ? <Button size="sm" variant="ghost" type="submit" name="clear" value="1">{copy.videoClear}</Button> : null}
              <span className="text-muted-foreground">{row.video ? `${row.video.provider} ${row.video.embedId}` : copy.videoNone}</span>
            </form>
          ))}
        </section>

        <form method="get" className="flex flex-wrap gap-2 px-4 text-sm">
          <input type="hidden" name="tab" value="resellers" />
          <select name="cert" defaultValue={state} aria-label={copy.certStateLabel} className="rounded-md border border-border px-2 py-1.5">
            <option value="">{copy.anyCertState}</option>
            {Object.entries(copy.certStates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <Button variant="outline" size="sm" type="submit">{copy.filter}</Button>
        </form>
        {rows.kind === 'ok' ? (
          <DataTable label={copy.certTable}>
            <THead><Tr>{copy.certColumns.map((column) => <Th key={column}>{column}</Th>)}</Tr></THead>
            <TBody>
              {rows.data.items.map((row) => (
                <Tr key={row.id}>
                  <Td>{row.name}<code className="block font-mono text-xs text-muted-foreground">{row.code}</code></Td>
                  <Td>
                    <Badge variant={row.state === 'CERTIFIED' ? 'reviewed' : 'neutral'}>{copy.certStates[row.state] ?? row.state}</Badge>
                    {row.exemptVersion ? <span className="block text-xs">{fill(copy.exempt, { version: row.exemptVersion, note: row.note ?? '' })}</span> : null}
                  </Td>
                  <Td>{row.certifiedVersion ? fill(copy.certified, { version: row.certifiedVersion, date: day(row.certifiedAt) }) : ''}</Td>
                  <Td><a className="underline" href={`/admin?tab=resellers&attempts=${row.id}${state ? `&cert=${state}` : ''}`}>{row.attempts}</a></Td>
                  <Td>{row.lastStatus ? fill(copy.latest, { status: copy.attemptStatuses[row.lastStatus] ?? row.lastStatus, score: row.lastScore ?? '', total: row.lastTotal ?? '' }) : ''}</Td>
                  <Td>
                    <form action={setCertification.bind(null, row.id)} className="flex flex-col gap-1">
                      <input name="reason" required minLength={3} maxLength={500} aria-label={copy.reason} placeholder={copy.reason} className="rounded-md border border-border px-2 py-1" />
                      <div className="flex gap-1">
                        {row.state === 'REVOKED' ? <Button size="sm" variant="outline" type="submit" name="action" value="REINSTATE">{copy.reinstate}</Button> : <Button size="sm" variant="ghost" type="submit" name="action" value="REVOKE">{copy.revoke}</Button>}
                        {row.state === 'RECERT_REQUIRED' ? <Button size="sm" variant="outline" type="submit" name="action" value="EXEMPT">{copy.exemptAction}</Button> : null}
                      </div>
                    </form>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </DataTable>
        ) : null}
        {history && history.kind === 'ok' ? (
          <section className="flex flex-col gap-2 px-4 pb-4 text-sm" aria-label={copy.history}>
            <h3 className="font-medium">{copy.history}</h3>
            <DataTable label={copy.historyTable}>
              <THead><Tr>{copy.historyColumns.map((column) => <Th key={column}>{column}</Th>)}</Tr></THead>
              <TBody>
                {history.data.items.map((attempt) => (
                  <Tr key={attempt.id}>
                    <Td>{t.dateTime(attempt.startedAt)}</Td>
                    <Td>{attempt.examVersion}</Td>
                    <Td>{copy.attemptStatuses[attempt.status] ?? attempt.status}</Td>
                    <Td>{attempt.score === null ? '' : `${attempt.score}/${attempt.total ?? ''}`}</Td>
                    <Td>{attempt.restudy.map((r) => r.title).join(', ')}</Td>
                  </Tr>
                ))}
              </TBody>
            </DataTable>
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}
