import type { CertificationView, Page, ResellerCustomerView, ResellerLedgerLineView, ResellerPayoutView, ResellerPortalView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, EmptyState, PageHeader, ProviderButton, DataTable, THead, Tr, Th, TBody, Td } from '@pactlab/ui';
import { getI18n } from '../../../lib/i18n/server';
import { keepParams, Pager, pageApiQuery, pagerLinks, readPage } from '../../_components/pager';
import { CopyButton } from '../_lib/copy-button';
import { apiGet } from '../deals/_lib/api';
import { OutcomeBanner } from '../deals/_lib/outcome';
import { ApiState } from '../deals/_lib/states';
import { acceptAgreement, connectPayouts, refreshConnect, registerProspect, transfer } from './actions';
import { CertificationCard } from './certification-card';

export const dynamic = 'force-dynamic';

interface Agreement {
  locale: string;
  version: number;
  title: string;
  subtitle: string;
  clauses: string[];
}
interface Statement {
  period: string;
  lines: ResellerLedgerLineView[];
  totals: { currency: string; amount: string }[];
}
interface Registration {
  id: string;
  prospectName: string;
  prospectDomain: string;
  status: 'PENDING' | 'APPROVED' | 'DENIED';
  expiresAt: string | null;
}

/**
 * The reseller's own console (T-093 Part 3): their code and link, the agreement they accepted, balances,
 * Stripe Connect payouts, tagged customers (commerce metadata only), the month's statement and deal
 * registrations. Only a reseller reaches it; the API answers 403 to anyone else.
 */
export default async function ResellerPortal({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const search = await searchParams;
  const t = await getI18n();
  const words = t.m.reseller;
  const header = <PageHeader title={words.title} description={words.description} />;
  const portal = await apiGet<ResellerPortalView>('/v1/reseller');
  if (portal.kind === 'forbidden') {
    return (
      <div className="flex max-w-4xl flex-col gap-4">
        {header}
        <EmptyState title={words.notReseller.title} description={words.notReseller.description} />
      </div>
    );
  }
  if (portal.kind !== 'ok') return <div className="flex max-w-4xl flex-col gap-4">{header}<ApiState result={portal} t={t} /></div>;
  const me = portal.data;
  const position = readPage(search);
  const [certification, kit, agreement, customers, statement, payouts, registrations] = await Promise.all([
    apiGet<CertificationView>('/v1/reseller/certification'),
    apiGet<{ unlocked: boolean; assets: ('pactlab-logo.png' | 'pactlab-icon.png')[] }>('/v1/reseller/certification/kit'),
    apiGet<Agreement>('/v1/reseller/agreement'),
    apiGet<Page<ResellerCustomerView>>(`/v1/reseller/customers?${pageApiQuery(position)}`),
    apiGet<Statement>('/v1/reseller/statement'),
    apiGet<{ items: ResellerPayoutView[] }>('/v1/reseller/payouts'),
    apiGet<Page<Registration>>('/v1/reseller/registrations?limit=20'),
  ]);
  const outcome = typeof search['outcome'] === 'string' ? search['outcome'] : undefined;
  const money = (amount: string, currency: string) => t.amount(amount, currency);
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      {header}
      <OutcomeBanner
        outcome={outcome === 'ok' ? 'ok-done' : outcome === 'passed' ? 'ok-passed' : outcome === 'failed' || outcome === 'expired' ? `exam-${outcome}` : outcome}
        messages={{ 'ok-done': words.done, 'ok-passed': words.certification.outcomes.passed, 'exam-failed': words.certification.outcomes.failed, 'exam-expired': words.certification.outcomes.expired, AGREEMENT_NOT_ACCEPTED: words.agreement.required, ...words.payouts.refused, ...words.certification.outcomes }}
        t={t}
      />
      {me.reseller.strategic ? <Badge variant="reviewed">{words.strategic}</Badge> : null}

      {certification.kind === 'ok' ? <CertificationCard view={certification.data} t={t} /> : <ApiState result={certification} t={t} />}

      <Card>
        <CardHeader><CardTitle>{words.code.title}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {me.reseller.codeStatus === 'REVOKED' ? <p>{words.code.revoked}</p> : null}
          {me.reseller.codeStatus !== 'REVOKED' && !me.certification.commerceActive ? <p role="status">{words.code.inactive}</p> : null}
          <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{words.code.code}</span><code className="font-mono">{me.reseller.code}</code><CopyButton text={me.reseller.code} label={words.code.copy} /></div>
          <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{words.code.link}</span><code className="break-all font-mono">{me.reseller.referralLink}</code><CopyButton text={me.reseller.referralLink} label={words.code.copy} /></div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{words.kit.title}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          {kit.kind === 'ok' && kit.data.unlocked ? (
            <ul className="flex flex-col gap-1">
              {kit.data.assets.map((asset) => <li key={asset}><a href={`/reseller/kit/${asset}`} className="underline">{words.kit.assets[asset === 'pactlab-logo.png' ? 'logo' : 'icon']}</a></li>)}
            </ul>
          ) : <p>{words.kit.locked}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{words.agreement.title}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {agreement.kind === 'ok' ? (
            <>
              <p className="font-medium">{agreement.data.title} · {agreement.data.subtitle}</p>
              <ol className="list-decimal space-y-2 pl-5">{agreement.data.clauses.map((clause) => <li key={clause}>{clause}</li>)}</ol>
            </>
          ) : null}
          {me.agreement.accepted ? (
            <p>{t.fill(words.agreement.accepted, { date: me.agreement.acceptedAt ? t.date(me.agreement.acceptedAt) : '', locale: me.agreement.locale ?? '' })}</p>
          ) : (
            <form action={acceptAgreement}>
              <input type="hidden" name="locale" value={agreement.kind === 'ok' ? agreement.data.locale : me.reseller.language} />
              <input type="hidden" name="version" value={me.agreement.version} />
              <Button type="submit">{words.agreement.accept}</Button>
            </form>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{words.balances.title}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {me.balances.length === 0 ? <p>{words.balances.empty}</p> : null}
          {me.balances.map((row) => (
            <div key={row.currency} className="flex flex-wrap items-center gap-4">
              <span>{words.balances.inClearance}: {money(row.inClearance, row.currency)}</span>
              <span>{words.balances.payable}: {money(row.payable, row.currency)}</span>
              <span>{words.balances.paid}: {money(row.paid, row.currency)}</span>
              {row.payable.startsWith('-') ? <span className="text-amber-900">{words.balances.negative}</span> : null}
              {me.connect.ready && !row.payable.startsWith('-') && row.payable !== '0' && !/^0(\.0+)?$/.test(row.payable) ? (
                <form action={transfer}><input type="hidden" name="currency" value={row.currency} /><Button size="sm" type="submit">{t.fill(words.payouts.transfer, { currency: row.currency })}</Button></form>
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{words.payouts.title}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {me.connect.ready ? <p>{words.payouts.connected}</p> : me.connect.connected ? (
            <div className="flex flex-wrap items-center gap-2"><span>{words.payouts.pending}</span><form action={refreshConnect}><Button size="sm" variant="outline" type="submit">{words.payouts.refresh}</Button></form></div>
          ) : (
            <form action={connectPayouts}><ProviderButton type="submit" provider="stripe" action="connect" disabled={!me.agreement.accepted} label={words.payouts.connect} locale={t.locale} /></form>
          )}
          {payouts.kind === 'ok' && payouts.data.items.length > 0 ? (
            <ul className="divide-y divide-border">
              {payouts.data.items.map((payout) => (
                <li key={payout.id} className="py-2">
                  {payout.fx && payout.payout
                    ? t.fill(words.payouts.converted, { amount: money(payout.amount.amount, payout.amount.currency), payout: money(payout.payout.amount, payout.payout.currency), rate: payout.fx.rate, date: t.date(payout.fx.date) })
                    : money(payout.amount.amount, payout.amount.currency)}
                  {payout.settledAt ? ` · ${t.date(payout.settledAt)}` : ''}
                </li>
              ))}
            </ul>
          ) : <EmptyState title={words.payouts.none} description={words.payouts.noneNote} />}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{words.customers.title}</CardTitle></CardHeader>
        <CardContent className="p-0">
          {customers.kind === 'ok' && customers.data.items.length > 0 ? (
            <>
              <ul className="divide-y divide-border text-sm" aria-label={words.customers.title}>
                {customers.data.items.map((customer) => (
                  <li key={customer.organizationId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <span className="font-medium">{customer.name}</span>
                    <span className="text-muted-foreground">
                      {customer.selfDealing ? words.customers.selfDealing : !customer.rate ? words.customers.notYet : customer.rate.ended ? words.customers.ended : t.fill(words.customers.year, { year: customer.rate.year, rate: customer.rate.rate, date: customer.rate.until ? t.date(customer.rate.until) : '' })}
                    </span>
                    {customer.collected.map((total) => <span key={total.currency}>{money(total.amount, total.currency)}</span>)}
                  </li>
                ))}
              </ul>
              <Pager label={words.customers.pager} base="/reseller" links={pagerLinks({ ...customers.data, itemCount: customers.data.items.length }, position, keepParams(search))} />
            </>
          ) : <p className="px-4 py-3 text-sm">{words.customers.empty}</p>}
        </CardContent>
      </Card>

      {statement.kind === 'ok' ? (
        <Card>
          <CardHeader><CardTitle>{t.fill(words.statement.title, { period: statement.data.period })}</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto text-sm">
            {statement.data.lines.length === 0 ? <p>{words.statement.empty}</p> : (
              <DataTable label={t.fill(words.statement.title, { period: statement.data.period })}>
                <THead><Tr><Th>{words.statement.customer}</Th><Th>{words.statement.charge}</Th><Th>{words.statement.rate}</Th><Th>{words.statement.amount}</Th><Th>{words.statement.state}</Th></Tr></THead>
                <TBody>
                  {statement.data.lines.map((line) => (
                    <Tr key={line.id}>
                      <Td>{line.customer} · {words.statement.kinds[line.kind]}</Td>
                      <Td>{line.charge ? money(line.charge.amount, line.charge.currency) : ''}</Td>
                      <Td>{line.rate}%</Td>
                      <Td>{money(line.amount.amount, line.amount.currency)}</Td>
                      <Td>{words.statement.states[line.state]}</Td>
                    </Tr>
                  ))}
                </TBody>
              </DataTable>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader><CardTitle>{words.registrations.title}</CardTitle></CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p>{words.registrations.body}</p>
          <form action={registerProspect} className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 font-medium">{words.registrations.name}<input name="prospectName" required minLength={2} maxLength={200} className="rounded-md border border-border px-2 py-1.5 font-normal" /></label>
            <label className="flex flex-col gap-1 font-medium">{words.registrations.domain}<input name="prospectDomain" required maxLength={200} className="rounded-md border border-border px-2 py-1.5 font-normal" /></label>
            <label className="flex flex-col gap-1 font-medium">{words.registrations.note}<input name="note" maxLength={1000} className="rounded-md border border-border px-2 py-1.5 font-normal" /></label>
            <Button size="sm" type="submit">{words.registrations.submit}</Button>
          </form>
          {registrations.kind === 'ok' && registrations.data.items.length > 0 ? (
            <ul className="divide-y divide-border">
              {registrations.data.items.map((row) => (
                <li key={row.id} className="py-2">
                  {row.prospectName} ({row.prospectDomain}) · {row.status === 'APPROVED' && row.expiresAt ? t.fill(words.registrations.status.APPROVED, { date: t.date(row.expiresAt) }) : words.registrations.status[row.status]}
                </li>
              ))}
            </ul>
          ) : <p>{words.registrations.empty}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
