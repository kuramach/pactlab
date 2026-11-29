import type { ExamAttemptSummaryView, Page } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@pactlab/ui';
import { apiGet } from '../(app)/deals/_lib/api';
import { publishExam, setCertification, setTrainingVideo } from './reseller-actions';
import { resellerCopy as copy } from './reseller-copy';

type Search = Record<string, string | string[] | undefined>;
const cell = 'px-3 py-2 align-top';
const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : '');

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
          <table className="w-full text-left" aria-label={copy.examVersionsTable}>
            <thead className="text-xs uppercase text-muted-foreground"><tr>{copy.examVersionColumns.map((column) => <th key={column} className={cell}>{column}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">
              {overview.data.published.map((row) => (
                <tr key={row.version}>
                  <td className={cell}>{row.version}</td>
                  <td className={cell}>{day(row.publishedAt)}</td>
                  <td className={cell}>{row.matchesRepo ? copy.bankMatches : copy.bankMissing}</td>
                </tr>
              ))}
            </tbody>
          </table>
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
          <table className="w-full text-left text-sm" aria-label={copy.certTable}>
            <thead className="text-xs uppercase text-muted-foreground"><tr>{copy.certColumns.map((column) => <th key={column} className={cell}>{column}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">
              {rows.data.items.map((row) => (
                <tr key={row.id}>
                  <td className={cell}>{row.name}<code className="block font-mono text-xs text-muted-foreground">{row.code}</code></td>
                  <td className={cell}>
                    <Badge variant={row.state === 'CERTIFIED' ? 'reviewed' : 'neutral'}>{copy.certStates[row.state] ?? row.state}</Badge>
                    {row.exemptVersion ? <span className="block text-xs">{fill(copy.exempt, { version: row.exemptVersion, note: row.note ?? '' })}</span> : null}
                  </td>
                  <td className={cell}>{row.certifiedVersion ? fill(copy.certified, { version: row.certifiedVersion, date: day(row.certifiedAt) }) : ''}</td>
                  <td className={cell}><a className="underline" href={`/admin?tab=resellers&attempts=${row.id}${state ? `&cert=${state}` : ''}`}>{row.attempts}</a></td>
                  <td className={cell}>{row.lastStatus ? fill(copy.latest, { status: copy.attemptStatuses[row.lastStatus] ?? row.lastStatus, score: row.lastScore ?? '', total: row.lastTotal ?? '' }) : ''}</td>
                  <td className={cell}>
                    <form action={setCertification.bind(null, row.id)} className="flex flex-col gap-1">
                      <input name="reason" required minLength={3} maxLength={500} aria-label={copy.reason} placeholder={copy.reason} className="rounded-md border border-border px-2 py-1" />
                      <div className="flex gap-1">
                        {row.state === 'REVOKED' ? <Button size="sm" variant="outline" type="submit" name="action" value="REINSTATE">{copy.reinstate}</Button> : <Button size="sm" variant="ghost" type="submit" name="action" value="REVOKE">{copy.revoke}</Button>}
                        {row.state === 'RECERT_REQUIRED' ? <Button size="sm" variant="outline" type="submit" name="action" value="EXEMPT">{copy.exemptAction}</Button> : null}
                      </div>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {history && history.kind === 'ok' ? (
          <section className="flex flex-col gap-2 px-4 pb-4 text-sm" aria-label={copy.history}>
            <h3 className="font-medium">{copy.history}</h3>
            <table className="w-full text-left" aria-label={copy.historyTable}>
              <thead className="text-xs uppercase text-muted-foreground"><tr>{copy.historyColumns.map((column) => <th key={column} className={cell}>{column}</th>)}</tr></thead>
              <tbody className="divide-y divide-border">
                {history.data.items.map((attempt) => (
                  <tr key={attempt.id}>
                    <td className={cell}>{attempt.startedAt.slice(0, 16).replace('T', ' ')}</td>
                    <td className={cell}>{attempt.examVersion}</td>
                    <td className={cell}>{copy.attemptStatuses[attempt.status] ?? attempt.status}</td>
                    <td className={cell}>{attempt.score === null ? '' : `${attempt.score}/${attempt.total ?? ''}`}</td>
                    <td className={cell}>{attempt.restudy.map((r) => r.title).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}
