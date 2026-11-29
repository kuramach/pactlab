import { PRICING_CURRENCIES, previewSampleSizes, type Page, type PriceBookHistoryView, type PriceBookPreviewView, type PriceBookVersionView, type PricingPromoView } from '@pactlab/contracts';
import { isPricingMarket, marketCurrency, PRICING_MARKETS, type PactQuote, type PricingMarket } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import Link from 'next/link';
import { apiGet, apiPost } from '../(app)/deals/_lib/api';
import { ApiState } from '../(app)/deals/_lib/states';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../_components/pager';
import type { I18n } from '../../lib/i18n';
import { createPricingPromo, discardDraft, publishDraft, saveDraft, setPricingPromoStatus, startDraft, suggestDraft } from './pricing-actions';
import { fieldLabel, MAX_BANDS } from './pricing-form';

type Search = Record<string, string | string[] | undefined>;
type Market = PricingMarket;
const field = 'rounded-md border border-border bg-background px-2 py-1.5 text-sm';
const cell = 'px-3 py-2 align-top';
const chip = (current: boolean) => `rounded-md border px-3 py-1 text-sm ${current ? 'border-indigo-ink bg-muted font-semibold' : 'border-border text-muted-foreground'}`;

/** The reader's formats for this screen: amounts in the book's currency, times in UTC. */
function formats(t: I18n) {
  const words = t.m.consolePricing;
  return {
    words,
    money: (amount: string | null, currency: string) => (amount === null ? words.noLimit : t.money({ amount, currency })),
    /** A market by name ("Germany"); its currency is shown beside it where amounts are typed. */
    market: (code: string) => (isPricingMarket(code) ? words.marketNames[code] : code),
    when: (at: string | null) => (at ? t.fill(words.at, { time: t.dateTime(at) }) : '—'),
  };
}
type Formats = ReturnType<typeof formats>;

/** Pact pricing in the console (T-177b, ADR 0061): each market's book, a draft to edit, preview and publish, and the history. */
export async function Pricing({ search, t }: { search: Search; t: I18n }) {
  const f = formats(t);
  const view = search['view'] === 'promos' ? 'promos' : 'books';
  const marketParam = typeof search['market'] === 'string' ? search['market'] : '';
  const market: Market = isPricingMarket(marketParam) ? marketParam : 'US';
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label={f.words.sections} className="flex flex-wrap gap-2">
        <Link href={`/admin?tab=pricing&market=${market}`} aria-current={view === 'books' ? 'page' : undefined} className={chip(view === 'books')}>
          {f.words.books}
        </Link>
        <Link href="/admin?tab=pricing&view=promos" aria-current={view === 'promos' ? 'page' : undefined} className={chip(view === 'promos')}>
          {f.words.promos}
        </Link>
      </nav>
      {view === 'books' ? <PriceBooks market={market} preview={search['preview'] === '1'} search={search} t={t} f={f} /> : <PricingPromos search={search} t={t} f={f} />}
    </div>
  );
}

// --- Price books ---------------------------------------------------------------------------------

async function liveBooks(): Promise<Map<string, PriceBookVersionView>> {
  const results = await Promise.all(PRICING_MARKETS.map((market) => apiGet<PriceBookVersionView>(`/v1/pricing/books/${market}`)));
  return new Map(results.flatMap((result) => (result.kind === 'ok' ? [[result.data.market, result.data] as const] : [])));
}

async function PriceBooks({ market, preview, search, t, f }: { market: Market; preview: boolean; search: Search; t: I18n; f: Formats }) {
  const words = f.words;
  const name = f.market(market);
  const [lives, latest, history] = await Promise.all([
    liveBooks(),
    apiGet<Page<PriceBookHistoryView>>(`/v1/admin/pricing/books?market=${market}&limit=1`),
    apiGet<Page<PriceBookHistoryView>>(`/v1/admin/pricing/books?${[`market=${market}`, pageApiQuery(readPage(search))].filter(Boolean).join('&')}`),
  ]);
  if (latest.kind !== 'ok') return <ApiState result={latest} t={t} />;
  if (history.kind !== 'ok') return <ApiState result={history} t={t} />;
  const live = lives.get(market) ?? null;
  // Versions count up, so an open draft (at most one per market) is always the newest.
  const newest = latest.data.items[0] ?? null;
  const draft = newest?.status === 'DRAFT' ? newest : null;
  const sizes = previewSampleSizes(marketCurrency(market));
  const previewed = draft && preview ? await apiPost<PriceBookPreviewView>(`/v1/admin/pricing/books/drafts/${draft.id}/preview`, { enterpriseValues: sizes.map((size) => size.amount) }) : null;

  return (
    <>
      <nav aria-label={words.markets} className="flex flex-wrap gap-2">
        {PRICING_MARKETS.map((code) => {
          const book = lives.get(code);
          return (
            <Link key={code} href={`/admin?tab=pricing&market=${code}`} aria-current={code === market ? 'page' : undefined} className={chip(code === market)}>
              {f.market(code)} <span className="text-xs text-muted-foreground">{t.fill(words.chipDetail, { currency: marketCurrency(code), state: book ? t.fill(words.version, { version: book.version }) : words.noBook })}</span>
            </Link>
          );
        })}
      </nav>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{live ? t.fill(words.live.title, { market: name, version: live.version }) : t.fill(words.live.none, { market: name })}</CardTitle>
          <CardDescription>{live ? t.fill(words.live.since, { market: name, time: f.when(live.effectiveFrom) }) : t.fill(words.live.refused, { market: name })}</CardDescription>
        </CardHeader>
        {live ? (
          <CardContent>
            <BookFigures book={live} label={t.fill(words.live.label, { market: name })} t={t} f={f} />
          </CardContent>
        ) : null}
      </Card>

      {draft ? <DraftEditor market={market} draft={draft} t={t} f={f} /> : <StartDraft market={market} live={live} newest={newest} lives={lives} t={t} f={f} />}

      {previewed ? (
        previewed.kind === 'ok' ? (
          <PreviewTable market={market} sizes={sizes} preview={previewed.data} draftVersion={draft?.version ?? 0} liveVersion={live?.version ?? null} t={t} f={f} />
        ) : (
          <p role="alert" className="text-sm text-red-700">
            {words.preview.failed}
          </p>
        )
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t.fill(words.history.title, { market: name })}</CardTitle>
          <CardDescription>{words.history.description}</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm" aria-label={t.fill(words.history.table, { market: name })}>
            <thead className="text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2">{words.history.version}</th>
                <th className="px-3 py-2">{words.history.effective}</th>
                <th className="px-3 py-2">{words.history.drafted}</th>
                <th className="px-3 py-2">{words.history.published}</th>
                <th className="px-3 py-2">{words.history.changed}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {history.data.items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-4 text-muted-foreground">
                    {t.fill(words.history.none, { market: name })}
                  </td>
                </tr>
              ) : null}
              {history.data.items.map((version) => (
                <tr key={version.id}>
                  <td className={cell}>
                    <span className="font-semibold">{t.fill(words.version, { version: version.version })}</span> <VersionBadge version={version} liveId={live?.id ?? null} t={t} />
                  </td>
                  <td className={`${cell} text-xs`}>{f.when(version.effectiveFrom)}</td>
                  <td className={`${cell} text-xs`}>
                    {version.seededFrom ? t.fill(words.history.seededBy, { date: version.seededFrom.approvedOn }) : (version.createdByName ?? words.anOperator)}
                    <span className="block text-muted-foreground">{f.when(version.createdAt)}</span>
                  </td>
                  <td className={`${cell} text-xs`}>
                    {version.publishedAt ? (
                      <>
                        {version.seededFrom ? t.fill(words.history.seededBy, { date: version.seededFrom.approvedOn }) : (version.publishedByName ?? words.anOperator)}
                        <span className="block text-muted-foreground">{f.when(version.publishedAt)}</span>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className={`${cell} text-xs`}>
                    <Changes version={version} t={t} f={f} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager label={t.fill(words.history.pages, { market: name })} base="/admin" links={pagerLinks({ ...history.data, itemCount: history.data.items.length }, readPage(search), keepParams(search), '', t)} t={t} />
        </CardContent>
      </Card>
    </>
  );
}

function VersionBadge({ version, liveId, t }: { version: PriceBookHistoryView; liveId: string | null; t: I18n }) {
  const status = t.m.consolePricing.history.status;
  if (version.status === 'DRAFT') return <Badge variant="draft">{status.draft}</Badge>;
  if (version.id === liveId) return <Badge variant="calculation">{status.live}</Badge>;
  if (version.effectiveFrom && Date.parse(version.effectiveFrom) > Date.now()) return <Badge variant="reviewed">{status.scheduled}</Badge>;
  return <Badge>{status.superseded}</Badge>;
}

/** Amounts in a change (fees, caps, budgets and band bounds) shown as money; counts and basis points as they are. */
const AMOUNT_FIELD = /(Fee|Cap|Flat|aiBudget|upTo)$/;

function Changes({ version, t, f }: { version: PriceBookHistoryView; t: I18n; f: Formats }) {
  const words = f.words.history;
  if (version.seededFrom) return <span>{t.fill(words.seeded, { date: version.seededFrom.approvedOn, source: version.seededFrom.source })}</span>;
  if (version.suggestedFrom) {
    const from = version.suggestedFrom;
    return <span>{t.fill(version.changes.length ? words.suggested : words.suggestedUnchanged, { currency: from.market ? f.market(from.market) : from.currency, version: from.version, rate: from.rate, date: from.rateDate })}</span>;
  }
  if (version.basedOnVersion === null) return <span>{words.first}</span>;
  if (version.changes.length === 0) return <span>{t.fill(words.unchanged, { version: version.basedOnVersion })}</span>;
  const shown = (value: string | null, name: string) => (value === null ? '—' : AMOUNT_FIELD.test(name) ? f.money(value, version.currency) : value);
  return (
    <ul aria-label={t.fill(words.changesLabel, { version: version.version })} className="flex flex-col gap-0.5">
      <li className="text-muted-foreground">{t.fill(words.from, { version: version.basedOnVersion })}</li>
      {version.changes.map((change) => (
        <li key={change.field}>{t.fill(words.change, { field: fieldLabel(change.field, t), from: shown(change.from, change.field), to: shown(change.to, change.field) })}</li>
      ))}
    </ul>
  );
}

/** The figures of one book: the fixed fee and what it includes, the bands, the cap, pilot pricing and rounding. */
function BookFigures({ book, label, t, f }: { book: Pick<PriceBookVersionView, 'currency' | 'fixedFee' | 'baseIncludes' | 'bands' | 'variableCap' | 'pilotFlat' | 'rounding'>; label: string; t: I18n; f: Formats }) {
  const words = f.words.figures;
  const lowerBounds = book.bands.map((_, index) => (index === 0 ? '0' : (book.bands[index - 1]?.upTo ?? '0')));
  return (
    <div className="flex flex-col gap-3 text-sm">
      <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-4" aria-label={label}>
        <div>
          <dt className="text-xs text-muted-foreground">{words.fixedFee}</dt>
          <dd className="font-semibold" data-numeric>
            {f.money(book.fixedFee, book.currency)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{words.variableCap}</dt>
          <dd className="font-semibold" data-numeric>
            {f.money(book.variableCap, book.currency)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{words.pilotFlat}</dt>
          <dd className="font-semibold" data-numeric>
            {f.money(book.pilotFlat, book.currency)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{words.rounding}</dt>
          <dd data-numeric>{book.rounding}</dd>
        </div>
      </dl>
      <table className="w-full text-left text-sm" aria-label={t.fill(words.bands, { label })}>
        <thead className="text-xs uppercase text-muted-foreground">
          <tr>
            <th className="py-1 pr-3">{words.enterpriseValue}</th>
            <th className="py-1 pr-3">{words.bps}</th>
            <th className="py-1 pr-3">{words.documents}</th>
            <th className="py-1 pr-3">{words.aiBudget}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          <tr>
            <td className="py-1 pr-3 text-muted-foreground">{words.fixedAlone}</td>
            <td className="py-1 pr-3">—</td>
            <td className="py-1 pr-3" data-numeric>
              {t.number(book.baseIncludes.documents)}
            </td>
            <td className="py-1 pr-3" data-numeric>
              {f.money(book.baseIncludes.aiBudget, book.currency)}
            </td>
          </tr>
          {book.bands.map((band, index) => {
            const from = f.money(lowerBounds[index] ?? '0', book.currency);
            return (
              <tr key={index}>
                <td className="py-1 pr-3" data-numeric>
                  {band.upTo ? t.fill(words.range, { from, to: f.money(band.upTo, book.currency) }) : t.fill(words.above, { from })}
                </td>
                <td className="py-1 pr-3" data-numeric>
                  {band.bps}
                </td>
                <td className="py-1 pr-3" data-numeric>
                  {t.number(band.includes.documents)}
                </td>
                <td className="py-1 pr-3" data-numeric>
                  {f.money(band.includes.aiBudget, book.currency)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function StartDraft({ market, live, newest, lives, t, f }: { market: Market; live: PriceBookVersionView | null; newest: PriceBookHistoryView | null; lives: Map<string, PriceBookVersionView>; t: I18n; f: Formats }) {
  const words = t.m.consolePricing.start;
  const name = f.market(market);
  const currency = marketCurrency(market);
  // Edit from the live version; with none live yet (only a scheduled one), from the newest version.
  const source = live ?? newest;
  const others = [...lives.values()].filter((book) => book.market !== market);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t.fill(words.title, { market: name })}</CardTitle>
        <CardDescription>{words.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {source ? (
          <form action={startDraft.bind(null, market, source.id)}>
            <Button type="submit">{t.fill(words.fromVersion, { version: source.version })}</Button>
          </form>
        ) : null}
        {!source && others.length > 0 ? (
          <form action={suggestDraft.bind(null, market)} aria-label={t.fill(words.suggestLabel, { market: name })} className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 font-medium">
              {words.convertFrom}
              <select name="fromVersionId" className={field} defaultValue={others[0]?.id}>
                {others.map((book) => (
                  <option key={book.id} value={book.id}>
                    {f.market(book.market)} ({book.currency}) {t.fill(t.m.consolePricing.version, { version: book.version })}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {t.fill(words.rate, { market: currency })}
              <input name="rate" required inputMode="decimal" placeholder="159.5" className={`${field} w-28`} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {words.rateDate}
              <input name="rateDate" type="date" required className={field} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {words.roundTo}
              <input name="rounding" required inputMode="decimal" placeholder={currency === 'JPY' || currency === 'INR' ? '1' : '0.01'} className={`${field} w-24`} />
            </label>
            <Button type="submit">{words.suggest}</Button>
            <span className="basis-full text-xs text-muted-foreground">{t.fill(words.suggestNote, { market: currency })}</span>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

function DraftEditor({ market, draft, t, f }: { market: Market; draft: PriceBookHistoryView; t: I18n; f: Formats }) {
  const words = t.m.consolePricing.draft;
  const name = f.market(market);
  const currency = marketCurrency(market);
  const rows = Math.min(draft.bands.length + 1, MAX_BANDS);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          {t.fill(words.title, { market: name, version: draft.version })} <Badge variant="draft">{words.badge}</Badge>
        </CardTitle>
        <CardDescription>
          {draft.basedOnVersion ? `${t.fill(words.basedOn, { version: draft.basedOnVersion })} ` : ''}
          {words.help}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <form action={saveDraft.bind(null, market, draft.id)} aria-label={t.fill(words.form, { market: name })} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="flex flex-col gap-1 font-medium">
              {t.fill(words.fixedFee, { market: currency })}
              <input name="fixedFee" required inputMode="decimal" defaultValue={draft.fixedFee} className={field} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {t.fill(words.variableCap, { market: currency })}
              <input name="variableCap" required inputMode="decimal" defaultValue={draft.variableCap} className={field} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {t.fill(words.pilotFlat, { market: currency })}
              <input name="pilotFlat" required inputMode="decimal" defaultValue={draft.pilotFlat} className={field} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {words.rounding}
              <input name="rounding" required inputMode="decimal" defaultValue={draft.rounding} className={field} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {words.baseDocuments}
              <input name="baseDocuments" required inputMode="numeric" defaultValue={draft.baseIncludes.documents} className={field} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {words.baseAiBudget}
              <input name="baseAiBudget" required inputMode="decimal" defaultValue={draft.baseIncludes.aiBudget} className={field} />
            </label>
          </div>
          <fieldset className="flex flex-col gap-2 rounded-md border border-border p-3">
            <legend className="px-1 font-medium">{words.bands}</legend>
            {Array.from({ length: rows }, (_, index) => {
              const band = draft.bands[index];
              const n = index + 1;
              return (
                <div key={index} className="flex flex-wrap items-end gap-2">
                  <span className="w-16 pb-2 text-xs text-muted-foreground">{band ? t.fill(words.band, { n }) : words.newBand}</span>
                  <label className="flex flex-col gap-1 text-xs">
                    {t.fill(words.upTo, { n })}
                    <input name={`band-${index}-upTo`} inputMode="decimal" defaultValue={band?.upTo ?? ''} placeholder={t.m.consolePricing.noLimit} className={`${field} w-40`} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    {t.fill(words.bps, { n })}
                    <input name={`band-${index}-bps`} inputMode="decimal" defaultValue={band?.bps ?? ''} className={`${field} w-24`} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    {t.fill(words.documents, { n })}
                    <input name={`band-${index}-documents`} inputMode="numeric" defaultValue={band?.includes.documents ?? ''} className={`${field} w-24`} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    {t.fill(words.aiBudget, { n })}
                    <input name={`band-${index}-aiBudget`} inputMode="decimal" defaultValue={band?.includes.aiBudget ?? ''} className={`${field} w-28`} />
                  </label>
                </div>
              );
            })}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" name="intent" value="preview">
              {words.saveAndPreview}
            </Button>
            <Button type="submit" name="intent" value="save" variant="outline">
              {words.save}
            </Button>
          </div>
        </form>
        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-4">
          <form action={publishDraft.bind(null, market, draft.id)} aria-label={t.fill(words.publishForm, { market: name, version: draft.version })} className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 font-medium">
              {words.effectiveFrom}
              <input name="effectiveFrom" type="datetime-local" className={field} />
            </label>
            <Button type="submit">{t.fill(words.publish, { version: draft.version })}</Button>
            <span className="basis-full text-xs text-muted-foreground">{words.publishNote}</span>
          </form>
          <form action={discardDraft.bind(null, market, draft.id)}>
            <Button type="submit" variant="ghost">
              {words.discard}
            </Button>
          </form>
        </div>
      </CardContent>
    </Card>
  );
}

function QuoteCells({ quote, t, f }: { quote: PactQuote | undefined; t: I18n; f: Formats }) {
  if (!quote) {
    return (
      <td colSpan={3} className={cell}>
        —
      </td>
    );
  }
  return (
    <>
      <td className={cell} data-numeric>
        {f.money(quote.fixed, quote.currency)}
      </td>
      <td className={cell} data-numeric>
        {f.money(quote.variable.amount, quote.currency)}
        {quote.variable.capped ? <span className="block text-xs text-muted-foreground">{t.m.consolePricing.preview.capped}</span> : null}
      </td>
      <td className={`${cell} font-semibold`} data-numeric>
        {f.money(quote.total, quote.currency)}
      </td>
    </>
  );
}

function PreviewTable({ market, sizes, preview, draftVersion, liveVersion, t, f }: { market: Market; sizes: { usd: string; amount: string }[]; preview: PriceBookPreviewView; draftVersion: number; liveVersion: number | null; t: I18n; f: Formats }) {
  const words = f.words.preview;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{liveVersion ? t.fill(words.title, { draft: draftVersion, live: liveVersion }) : t.fill(words.titleNoLive, { draft: draftVersion })}</CardTitle>
        <CardDescription>{words.description}</CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full text-left text-sm" aria-label={words.table}>
          <thead className="text-xs uppercase text-muted-foreground">
            <tr>
              <th className={cell} rowSpan={2}>
                {words.dealSize}
              </th>
              <th className={`${cell} border-l border-border`} colSpan={3}>
                {liveVersion ? t.fill(words.liveVersion, { version: liveVersion }) : words.noLive}
              </th>
              <th className={`${cell} border-l border-border`} colSpan={3}>
                {t.fill(words.draftVersion, { version: draftVersion })}
              </th>
            </tr>
            <tr>
              <th className={`${cell} border-l border-border`}>{words.fixed}</th>
              <th className={cell}>{words.variable}</th>
              <th className={cell}>{words.total}</th>
              <th className={`${cell} border-l border-border`}>{words.fixed}</th>
              <th className={cell}>{words.variable}</th>
              <th className={cell}>{words.total}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sizes.map((size, index) => (
              <tr key={size.amount}>
                <th scope="row" className={`${cell} font-medium`} data-numeric>
                  {t.money({ amount: size.amount, currency: marketCurrency(market) }, { compact: true })}
                  {marketCurrency(market) !== 'USD' ? <span className="block text-xs font-normal text-muted-foreground">{t.fill(words.about, { usd: t.money({ amount: size.usd, currency: 'USD' }, { compact: true }) })}</span> : null}
                </th>
                <QuoteCells quote={preview.live?.[index]} t={t} f={f} />
                <QuoteCells quote={preview.draft[index]} t={t} f={f} />
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

// --- Promo codes for pacts -----------------------------------------------------------------------

function effectOf(promo: PricingPromoView, t: I18n, f: Formats): string {
  const words = f.words.promo;
  switch (promo.effect) {
    case 'PERCENT_TOTAL':
      return t.fill(words.percentTotal, { percent: promo.percent ?? '' });
    case 'PERCENT_FIXED':
      return t.fill(words.percentFixed, { percent: promo.percent ?? '' });
    case 'AMOUNT_OFF':
      return t.fill(words.amountOff, { amount: f.money(promo.amount ?? '0', promo.currency ?? 'USD') });
    case 'PILOT_FLAT':
      return t.fill(words.pilotAt, { amount: f.money(promo.pilotFlat ?? '0', promo.currency ?? 'USD') });
    case 'WAIVE_VARIABLE':
      return words.effects.WAIVE_VARIABLE;
  }
}

async function PricingPromos({ search, t, f }: { search: Search; t: I18n; f: Formats }) {
  const words = f.words.promo;
  const result = await apiGet<Page<PricingPromoView>>(`/v1/admin/pricing/promos?${pageApiQuery(readPage(search))}`);
  if (result.kind !== 'ok') return <ApiState result={result} t={t} />;
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{words.newTitle}</CardTitle>
          <CardDescription>{words.newDescription}</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={createPricingPromo} aria-label={words.form} className="grid gap-3 text-sm sm:grid-cols-2">
            <label className="flex flex-col gap-1 font-medium">
              {words.code}
              <input name="code" required pattern="[A-Za-z0-9-]{4,40}" placeholder={words.codePlaceholder} className={`${field} uppercase`} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {words.description}
              <input name="description" required maxLength={200} className={field} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {words.effect}
              <select name="effect" defaultValue="PERCENT_TOTAL" className={field}>
                {Object.entries(words.effects).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <label className="flex flex-col gap-1 font-medium">
                {words.value}
                <input name="value" inputMode="decimal" placeholder="20" className={`${field} w-28`} />
              </label>
              <label className="flex flex-col gap-1 font-medium">
                {words.currency}
                <select name="currency" defaultValue="" className={field}>
                  <option value="">—</option>
                  {PRICING_CURRENCIES.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <fieldset className="flex flex-col gap-1">
              <legend className="font-medium">{words.marketsLegend}</legend>
              <div className="flex flex-wrap gap-3">
                {PRICING_CURRENCIES.map((code) => (
                  <label key={code} className="flex items-center gap-1">
                    <input type="checkbox" name="markets" value={code} /> {code}
                  </label>
                ))}
              </div>
              <span className="text-xs text-muted-foreground">{words.marketsNote}</span>
            </fieldset>
            <label className="flex flex-col gap-1 font-medium">
              {words.scope}
              <select name="scope" defaultValue="ANY" className={field}>
                <option value="ANY">{words.scopes.ANY}</option>
                <option value="PILOT_ONLY">{words.scopes.PILOT_ONLY}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {words.validFrom}
              <input name="validFrom" type="date" className={field} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {words.validUntil}
              <input name="validUntil" type="date" className={field} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {words.maxRedemptions}
              <input name="maxRedemptions" type="number" min={1} className={field} />
            </label>
            <label className="flex flex-col gap-1 font-medium">
              {words.maxPerOrganization}
              <input name="maxPerOrganization" type="number" min={1} max={1000} defaultValue={1} className={field} />
            </label>
            <label className="flex items-center gap-2 self-end">
              <input type="checkbox" name="stackable" /> {words.stackable}
            </label>
            <div className="sm:col-span-2">
              <Button type="submit">{words.create}</Button>
            </div>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full text-left text-sm" aria-label={words.table}>
            <thead className="text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2">{words.columns.code}</th>
                <th className="px-3 py-2">{words.columns.gives}</th>
                <th className="px-3 py-2">{words.columns.scope}</th>
                <th className="px-3 py-2">{words.columns.window}</th>
                <th className="px-3 py-2">{words.columns.cap}</th>
                <th className="px-3 py-2">{words.columns.redemptions}</th>
                <th className="px-3 py-2">{words.columns.status}</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {result.data.items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-4 text-muted-foreground">
                    {words.none}
                  </td>
                </tr>
              ) : null}
              {result.data.items.map((promo) => {
                const next = promo.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
                return (
                  <tr key={promo.id}>
                    <td className={cell}>
                      <span className="font-mono font-semibold">{promo.code}</span>
                      <span className="block text-xs text-muted-foreground">{promo.description}</span>
                    </td>
                    <td className={cell}>
                      {effectOf(promo, t, f)}
                      {promo.stackable ? <span className="block text-xs text-muted-foreground">{words.stacks}</span> : null}
                    </td>
                    <td className={`${cell} text-xs`}>
                      {promo.markets.length ? promo.markets.join(', ') : words.everyMarket}
                      <span className="block text-muted-foreground">{promo.scope === 'ORGANIZATIONS' ? t.fill(words.namedOrganizations, { count: t.number(promo.organizationIds.length) }) : words.scopes[promo.scope]}</span>
                    </td>
                    <td className={`${cell} text-xs`}>{t.fill(words.window, { from: t.date(promo.validFrom), until: promo.validUntil ? t.date(promo.validUntil) : words.noEnd })}</td>
                    <td className={`${cell} text-xs`}>
                      {promo.maxRedemptions ? t.fill(words.capTotal, { count: t.number(promo.maxRedemptions) }) : words.noCap}
                      <span className="block text-muted-foreground">{t.fill(words.perOrganization, { count: t.number(promo.maxPerOrganization) })}</span>
                    </td>
                    <td className={`${cell} text-xs`}>
                      <span data-numeric>{t.number(promo.redemptions)}</span>
                      {promo.byMarket.map((entry) => (
                        <span key={entry.currency} className="block text-muted-foreground">
                          {t.fill(words.byMarket, { currency: entry.currency, uses: t.number(entry.uses), forgone: f.money(entry.forgone, entry.currency) })}
                        </span>
                      ))}
                    </td>
                    <td className={cell}>
                      <Badge variant={promo.status === 'ACTIVE' ? 'calculation' : promo.status === 'PAUSED' ? 'draft' : 'neutral'}>{words.status[promo.status]}</Badge>
                    </td>
                    <td className={cell}>
                      {promo.status !== 'EXPIRED' ? (
                        <div className="flex gap-1">
                          <form action={setPricingPromoStatus.bind(null, promo.id, next)}>
                            <Button type="submit" size="sm" variant="outline" aria-label={t.fill(next === 'PAUSED' ? words.pauseLabel : words.resumeLabel, { code: promo.code })}>
                              {next === 'PAUSED' ? words.pause : words.resume}
                            </Button>
                          </form>
                          <form action={setPricingPromoStatus.bind(null, promo.id, 'EXPIRED')}>
                            <Button type="submit" size="sm" variant="ghost" aria-label={t.fill(words.expireLabel, { code: promo.code })}>
                              {words.expire}
                            </Button>
                          </form>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Pager label={words.pages} base="/admin" links={pagerLinks({ ...result.data, itemCount: result.data.items.length }, readPage(search), keepParams(search), '', t)} t={t} />
        </CardContent>
      </Card>
    </>
  );
}
