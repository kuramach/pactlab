import type { Page, ResellerApplicationView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, DataTable, TBody, Td, TEmpty, Th, THead, Tr } from '@pactlab/ui';
import { RESELLER_MARKET_CODES } from '@pactlab/domain';
import { apiGet } from '../(app)/deals/_lib/api';
import { ApiState } from '../(app)/deals/_lib/states';
import { keepParams, Pager, pageApiQuery, pagerLinks, readPage } from '../_components/pager';
import { decideApplication, decideRegistration, reassignCustomer, setStanding } from './reseller-actions';
import { ResellerCertification } from './reseller-certification';
import { resellerCopy as copy } from './reseller-copy';
import { getI18n } from '../../lib/i18n/server';

type Search = Record<string, string | string[] | undefined>;
interface ResellerRow { id: string; name: string; code: string; codeStatus: string; tier: string; standing: 'ACTIVE' | 'EXITED' | 'TERMINATED_FOR_CAUSE'; country: string; language: string; payoutCurrency: string; connectReady: boolean; customers: number }
interface RegistrationRow { id: string; resellerName: string; prospectName: string; prospectDomain: string; createdAt: string }
interface FlagRow { id: string; resellerName: string | null; flag: string; target: string; at: string }

/** The reseller program in the operator console (T-093 Part 5): applications by market, resellers, certification (T-191), registrations, flags. */
export async function Resellers({ search }: { search: Search }) {
  const t = await getI18n();
  const status = typeof search['status'] === 'string' ? search['status'] : 'SUBMITTED';
  const country = typeof search['country'] === 'string' ? search['country'] : '';
  const query = new URLSearchParams(Object.entries({ status, country }).filter((entry) => Boolean(entry[1])));
  const position = pageApiQuery(readPage(search));
  const [applications, resellers, registrations, flags] = await Promise.all([
    apiGet<Page<ResellerApplicationView>>(`/v1/admin/resellers/applications?${[query.toString(), position].filter(Boolean).join('&')}`),
    apiGet<Page<ResellerRow>>('/v1/admin/resellers?limit=50'),
    apiGet<Page<RegistrationRow>>('/v1/admin/resellers/registrations?status=PENDING&limit=50'),
    apiGet<Page<FlagRow>>('/v1/admin/resellers/flags?limit=50'),
  ]);
  if (applications.kind !== 'ok') return <ApiState result={applications} />;
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader><CardTitle>{copy.applications}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3 p-0">
          <form method="get" className="flex flex-wrap gap-2 px-4 text-sm">
            <input type="hidden" name="tab" value="resellers" />
            <select name="status" defaultValue={status} aria-label={copy.statusLabel} className="rounded-md border border-border px-2 py-1.5">
              <option value="">{copy.anyStatus}</option>
              {['SUBMITTED', 'NEEDS_INFO', 'APPROVED', 'REJECTED'].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <select name="country" defaultValue={country} aria-label={copy.countryLabel} className="rounded-md border border-border px-2 py-1.5">
              <option value="">{copy.anyCountry}</option>
              {RESELLER_MARKET_CODES.map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
            <Button variant="outline" size="sm" type="submit">{copy.filter}</Button>
          </form>
          <DataTable label={copy.applicationsTable}>
            <THead><Tr>{copy.applicationColumns.map((column) => <Th key={column}>{column}</Th>)}</Tr></THead>
            <TBody>
              {applications.data.items.map((app) => (
                <Tr key={app.id}>
                  <Td>{app.firmName}{app.website ? <span className="block text-xs text-muted-foreground">{app.website}</span> : null}{app.message ? <span className="block text-xs">{app.message}</span> : null}</Td>
                  <Td>{app.contactName}<span className="block text-xs text-muted-foreground">{app.email}</span></Td>
                  <Td>{app.country} · {app.language} · {app.payoutCountry}</Td>
                  <Td>{app.partnerType}</Td>
                  <Td><Badge variant={app.status === 'APPROVED' ? 'reviewed' : 'neutral'}>{app.status}</Badge>{app.code ? <code className="block font-mono text-xs">{app.code}</code> : null}</Td>
                  <Td>
                    {app.status === 'SUBMITTED' || app.status === 'NEEDS_INFO' ? (
                      <form action={decideApplication.bind(null, app.id)} className="flex flex-col gap-1">
                        <input name="note" maxLength={1000} aria-label={copy.note} placeholder={copy.note} className="rounded-md border border-border px-2 py-1" />
                        <div className="flex gap-1">
                          <Button size="sm" type="submit" name="decision" value="APPROVE">{copy.approve}</Button>
                          <Button size="sm" variant="outline" type="submit" name="decision" value="REQUEST_INFO">{copy.askInfo}</Button>
                          <Button size="sm" variant="ghost" type="submit" name="decision" value="REJECT">{copy.reject}</Button>
                        </div>
                      </form>
                    ) : null}
                  </Td>
                </Tr>
              ))}
              {applications.data.items.length === 0 ? <TEmpty columns={copy.applicationColumns.length}>{copy.none}</TEmpty> : null}
            </TBody>
          </DataTable>
          <Pager label={copy.pager} base="/admin" links={pagerLinks({ ...applications.data, itemCount: applications.data.items.length }, readPage(search), keepParams(search))} />
        </CardContent>
      </Card>

      {resellers.kind === 'ok' ? (
        <Card>
          <CardHeader><CardTitle>{copy.resellers}</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable label={copy.resellersTable}>
              <THead><Tr>{copy.resellerColumns.map((column) => <Th key={column}>{column}</Th>)}</Tr></THead>
              <TBody>
                {resellers.data.items.map((row) => (
                  <Tr key={row.id}>
                    <Td>{row.name}<span className="block font-mono text-xs text-muted-foreground">{row.id}</span></Td>
                    <Td className="font-mono">{row.code} · {row.codeStatus}</Td>
                    <Td>{row.country} · {row.language} · {row.payoutCurrency}</Td>
                    <Td>{row.tier}</Td>
                    <Td>
                      <form action={setStanding.bind(null, row.id)} className="flex gap-1">
                        <select name="standing" defaultValue={row.standing} aria-label={copy.standingLabel} className="rounded-md border border-border px-2 py-1">
                          {Object.entries(copy.standings).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                        <Button size="sm" variant="outline" type="submit">{copy.setStanding}</Button>
                      </form>
                    </Td>
                    <Td>{row.customers}</Td>
                    <Td>{row.connectReady ? copy.connectReady : copy.connectMissing}</Td>
                  </Tr>
                ))}
              </TBody>
            </DataTable>
            <form action={reassignCustomer} className="flex flex-wrap items-end gap-2 p-4 text-sm" aria-label={copy.reassign}>
              <input name="customer" required aria-label={copy.reassignCustomer} placeholder={copy.reassignCustomer} className="w-72 rounded-md border border-border px-2 py-1.5 font-mono" />
              <input name="to" required aria-label={copy.reassignTo} placeholder={copy.reassignTo} className="w-72 rounded-md border border-border px-2 py-1.5 font-mono" />
              <input name="reason" required minLength={3} maxLength={500} aria-label={copy.reassignReason} placeholder={copy.reassignReason} className="w-72 rounded-md border border-border px-2 py-1.5" />
              <Button size="sm" type="submit">{copy.reassignSubmit}</Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <ResellerCertification search={search} />

      {registrations.kind === 'ok' ? (
        <Card>
          <CardHeader><CardTitle>{copy.registrations}</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable label={copy.registrationsTable}>
              <THead><Tr>{copy.registrationColumns.map((column) => <Th key={column}>{column}</Th>)}</Tr></THead>
              <TBody>
                {registrations.data.items.map((row) => (
                  <Tr key={row.id}>
                    <Td>{row.resellerName}</Td>
                    <Td>{row.prospectName}<span className="block text-xs text-muted-foreground">{row.prospectDomain}</span></Td>
                    <Td>{t.dateTime(row.createdAt)}</Td>
                    <Td>
                      <form action={decideRegistration.bind(null, row.id)} className="flex gap-1">
                        <Button size="sm" type="submit" name="approve" value="true">{copy.approveRegistration}</Button>
                        <Button size="sm" variant="ghost" type="submit" name="approve" value="false">{copy.denyRegistration}</Button>
                      </form>
                    </Td>
                  </Tr>
                ))}
                {registrations.data.items.length === 0 ? <TEmpty columns={copy.registrationColumns.length}>{copy.none}</TEmpty> : null}
              </TBody>
            </DataTable>
          </CardContent>
        </Card>
      ) : null}

      {flags.kind === 'ok' ? (
        <Card>
          <CardHeader><CardTitle>{copy.flags}</CardTitle></CardHeader>
          <CardContent className="p-0">
            <DataTable label={copy.flagsTable}>
              <THead><Tr>{copy.flagColumns.map((column) => <Th key={column}>{column}</Th>)}</Tr></THead>
              <TBody>
                {flags.data.items.map((row) => (
                  <Tr key={row.id}>
                    <Td>{t.dateTime(row.at)}</Td>
                    <Td>{row.resellerName ?? ''}</Td>
                    <Td>{copy.flagNames[row.flag] ?? row.flag}</Td>
                    <Td className="font-mono text-xs">{row.target}</Td>
                  </Tr>
                ))}
                {flags.data.items.length === 0 ? <TEmpty columns={copy.flagColumns.length}>{copy.none}</TEmpty> : null}
              </TBody>
            </DataTable>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
