import type { ListingInterestView, ListingMediaView, ListingPropertyFact, ListingView, Page } from '@pactlab/contracts';
import { Badge, Button, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, FileDrop } from '@pactlab/ui';
import { ArrowDown, ArrowUp, Eye, ExternalLink, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../../../../_components/pager';
import { CopyButton } from '../../../_lib/copy-button';
import { serverEnv } from '../../../../../lib/env';
import { embedUrl, Teaser } from '../../../../listings/_lib/teaser';
import { apiGet, apiSend } from '../../_lib/api';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { ApiState } from '../../_lib/states';
import { addImages, addVideo, approveInterest, captionMedia, declineInterest, moveMedia, removeMedia, saveListing, saveProperty, setListingStatus } from './actions';
import { pactCurrency } from '../../_lib/pact-currency';

export const dynamic = 'force-dynamic';

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';
const STATUS_VARIANT: Record<string, 'draft' | 'calculation' | 'neutral'> = { DRAFT: 'draft', PUBLISHED: 'calculation', CLOSED: 'neutral' };

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      {children}
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function MediaEditor({ dealId, media, t }: { dealId: string; media: readonly ListingMediaView[]; t: I18n }) {
  const c = t.m.listing.media;
  const ids = media.map((item) => item.id);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 md:grid-cols-2">
        <form action={addImages.bind(null, dealId)} className="flex flex-col gap-2 rounded-xl border border-border p-3">
          <span className="text-sm font-medium">{c.addPictures}</span>
          <FileDrop name="images" accept="image/jpeg,image/png,image/webp" multiple compact formats={['JPEG', 'PNG', 'WebP']} hint={c.addPicturesHint} label={c.addPictures} copy={t.m.common.fileDrop} />
          <Field label={c.captionSingle}>
            <input name="caption" maxLength={200} className={inputClass} />
          </Field>
          <Button type="submit" size="sm" variant="outline">
            {c.upload}
          </Button>
        </form>
        <form action={addVideo.bind(null, dealId)} className="flex flex-col gap-2 rounded-xl border border-border p-3">
          <Field label={c.videoLink} hint={c.videoHint}>
            <input name="url" type="url" placeholder={c.videoPlaceholder} className={inputClass} />
          </Field>
          <Field label={c.caption}>
            <input name="caption" maxLength={200} className={inputClass} />
          </Field>
          <Button type="submit" size="sm" variant="outline">
            {c.addVideo}
          </Button>
        </form>
      </div>
      {media.length > 0 ? (
        <ol className="flex flex-col gap-2" aria-label={c.aria}>
          {media.map((item, index) => {
            const video = item.kind === 'VIDEO' ? embedUrl(item) : null;
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-2 text-sm">
                {item.kind === 'IMAGE' ? (
                  <img src={`/deals/${dealId}/listing/media/${item.id}`} alt={item.caption ?? c.picture} className="h-16 w-24 rounded object-cover" />
                ) : (
                  <span className="flex h-16 w-24 items-center justify-center rounded bg-navy text-xs font-semibold text-white">{item.videoProvider === 'VIMEO' ? 'Vimeo' : 'YouTube'}</span>
                )}
                <form action={captionMedia.bind(null, dealId, item.id)} className="flex flex-1 items-center gap-2">
                  <input name="caption" maxLength={200} defaultValue={item.caption ?? ''} placeholder={c.caption} aria-label={t.fill(c.captionFor, { n: index + 1 })} className={inputClass} />
                  <Button type="submit" size="sm" variant="ghost">
                    {c.save}
                  </Button>
                </form>
                {video ? (
                  <a href={video} target="_blank" rel="noreferrer" className="text-xs text-indigo-ink underline">
                    {c.watch}
                  </a>
                ) : null}
                <span className="flex gap-1">
                  <form action={moveMedia.bind(null, dealId, ids, index, -1)}>
                    <Button type="submit" size="sm" variant="ghost" disabled={index === 0} aria-label={t.fill(c.moveUp, { n: index + 1 })}>
                      <ArrowUp aria-hidden className="h-4 w-4" />
                    </Button>
                  </form>
                  <form action={moveMedia.bind(null, dealId, ids, index, 1)}>
                    <Button type="submit" size="sm" variant="ghost" disabled={index === ids.length - 1} aria-label={t.fill(c.moveDown, { n: index + 1 })}>
                      <ArrowDown aria-hidden className="h-4 w-4" />
                    </Button>
                  </form>
                  <form action={removeMedia.bind(null, dealId, item.id)}>
                    <Button type="submit" size="sm" variant="ghost" aria-label={t.fill(c.remove, { n: index + 1 })}>
                      <Trash2 aria-hidden className="h-4 w-4" />
                    </Button>
                  </form>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">{c.none}</p>
      )}
    </div>
  );
}

function Requests({ dealId, items, t }: { dealId: string; items: ListingInterestView[]; t: I18n }) {
  const c = t.m.listing;
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{c.requests.none}</p>;
  return (
    <ul className="divide-y divide-border" aria-label={c.requests.aria}>
      {items.map((item) => (
        <li key={item.id} className="flex flex-col gap-2 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{item.name}</span>
            <span className="text-muted-foreground">· {item.firm} · {item.email}</span>
            <Badge variant={item.status === 'APPROVED' ? 'calculation' : item.status === 'DECLINED' ? 'neutral' : 'draft'}>{c.requestStatuses[item.status]}</Badge>
          </div>
          <p className="text-muted-foreground">{item.confirmedAt ? t.fill(c.requests.confirmed, { intent: c.intents[item.intent] ?? item.intent, date: item.confirmedAt.slice(0, 10) }) : (c.intents[item.intent] ?? item.intent)}</p>
          {item.message ? <p className="whitespace-pre-wrap">“{item.message}”</p> : null}
          {item.status === 'NEW' ? (
            <div className="flex flex-wrap items-end gap-3">
              <form action={approveInterest.bind(null, dealId, item.id)}>
                <Button type="submit" size="sm" title={t.fill(c.requests.approveTitle, { firm: item.firm, email: item.email })}>
                  {c.requests.approve}
                </Button>
              </form>
              <form action={declineInterest.bind(null, dealId, item.id)} className="flex flex-wrap items-end gap-2">
                <input name="note" maxLength={1000} placeholder={c.requests.notePlaceholder} className={`${inputClass} w-64`} aria-label={t.fill(c.requests.noteTo, { name: item.name })} />
                <Button type="submit" size="sm" variant="outline">
                  {c.requests.decline}
                </Button>
              </form>
            </div>
          ) : item.decisionNote ? (
            <p className="text-xs text-muted-foreground">{t.fill(c.requests.yourNote, { note: item.decisionNote })}</p>
          ) : null}
          {item.status === 'NEW' ? <p className="text-xs text-muted-foreground">{t.fill(c.requests.approvingNote, { firm: item.firm, email: item.email })}</p> : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * The pact's public page: a teaser the seller writes and publishes at an unguessable link,
 * and the requests for access interested buyers leave on it.
 */
type LookupResult = Awaited<ReturnType<typeof apiSend<{ available: boolean; formattedAddress: string | null; facts: ListingPropertyFact[] }>>> | null;

/**
 * The property behind the teaser (batch 2): look its facts up by address
 * (RentCast in the US), approve the ones to show, save. The address is public
 * only on a named page; anonymous pages show the facts alone.
 */
function PropertyCard({ dealId, listing, lookupAddress, lookupCountry, lookup, t }: { dealId: string; listing: ListingView; lookupAddress: string; lookupCountry: 'US' | 'GB'; lookup: LookupResult; t: I18n }) {
  const c = t.m.listing.property;
  const proposals = lookup?.kind === 'ok' ? lookup.data : null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{c.title}</CardTitle>
        <CardDescription>
          {c.description} {listing.visibility === 'NAMED' ? c.namedNote : c.anonymousNote}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {listing.propertyFacts.length > 0 || listing.propertyAddress ? (
          <div className="flex flex-col gap-1">
            {listing.propertyAddress ? <span className="font-semibold">{listing.propertyAddress}</span> : null}
            <span className="text-muted-foreground">{listing.propertyFacts.map((fact) => `${fact.label}: ${fact.value}`).join(' · ') || c.noFacts}</span>
          </div>
        ) : null}
        <form method="get" className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-72 flex-1 flex-col gap-1">
            <span className="text-xs text-muted-foreground">{c.address}</span>
            <input name="address" required minLength={5} maxLength={300} defaultValue={lookupAddress || listing.propertyAddress || ''} placeholder={c.addressPlaceholder} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{c.country}</span>
            <select name="country" defaultValue={lookupCountry} className={inputClass}>
              <option value="US">{c.us}</option>
              <option value="GB">{c.gb}</option>
            </select>
          </label>
          <Button type="submit" size="sm" variant="outline">
            {c.lookUp}
          </Button>
        </form>
        {lookup && lookup.kind !== 'ok' ? <p role="alert" className="text-amber-800">{c.unreachable}</p> : null}
        {proposals && !proposals.available ? <p className="text-muted-foreground">{c.unavailable}</p> : null}
        {proposals?.available && proposals.facts.length === 0 ? <p className="text-muted-foreground">{c.notFound}</p> : null}
        {proposals?.available && proposals.facts.length > 0 ? (
          <form action={saveProperty.bind(null, dealId)} className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <input type="hidden" name="address" value={proposals.formattedAddress ?? lookupAddress} />
            <span className="font-semibold">{proposals.formattedAddress ?? lookupAddress}</span>
            <span className="text-xs text-muted-foreground">{c.tick}</span>
            {proposals.facts.map((fact, index) => (
              <div key={fact.key} className="grid items-center gap-2 sm:grid-cols-[1.5rem_10rem_1fr_8rem]">
                <input type="checkbox" name={`use-${index}`} defaultChecked aria-label={t.fill(c.show, { label: fact.label })} className="h-4 w-4 accent-navy" />
                <span>{fact.label}</span>
                <input name={`value-${index}`} defaultValue={fact.value} maxLength={120} className={inputClass} aria-label={t.fill(c.valueOf, { label: fact.label })} />
                <span className="text-xs text-muted-foreground">{fact.source}</span>
                <input type="hidden" name={`fact-${index}`} value={JSON.stringify({ key: fact.key, label: fact.label, source: fact.source, retrievedAt: fact.retrievedAt })} />
              </div>
            ))}
            <Button type="submit" size="sm" className="self-start">
              {c.saveToTeaser}
            </Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

export default async function ListingTab({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined> & { outcome?: string; address?: string; country?: string }> }) {
  const t = await getI18n();
  const c = t.m.listing;
  const { dealId } = await params;
  const query = await searchParams;
  const outcomeText = (c.outcomes as Readonly<Record<string, string>>)[query.outcome ?? ''];
  const outcome = outcomeText ? { tone: (query.outcome ?? '').startsWith('ok') ? 'ok' : 'error', text: outcomeText } : null;
  // A property lookup asked for (batch 2): proposals only, shown for the seller to approve.
  const lookupAddress = typeof query.address === 'string' ? query.address.trim().slice(0, 300) : '';
  const lookupCountry = query.country === 'GB' ? 'GB' : 'US';
  const lookup =
    lookupAddress.length >= 5
      ? await apiSend<{ available: boolean; formattedAddress: string | null; facts: ListingPropertyFact[] }>('POST', `/v1/deals/${dealId}/listing/property-lookup`, { address: lookupAddress, country: lookupCountry })
      : null;
  const [result, interests] = await Promise.all([apiGet<{ listing: ListingView | null }>(`/v1/deals/${dealId}/listing`), apiGet<Page<ListingInterestView>>(`/v1/deals/${dealId}/listing/interests?${pageApiQuery(readPage(query, 'requests'))}`)]);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const listing = result.data.listing;
  const link = listing ? new URL(`/listings/${listing.slug}`, serverEnv().APP_BASE_URL ?? 'http://localhost:3000').toString() : null;
  const currency = await pactCurrency(dealId);
  const draft = {
    visibility: listing?.visibility ?? 'ANONYMOUS',
    codename: listing?.codename ?? '',
    publicName: listing?.publicName ?? null,
    headline: listing?.headline ?? '',
    sector: listing?.sector ?? null,
    region: listing?.region ?? null,
    sizeBand: listing?.sizeBand ?? null,
    asking: listing?.asking ?? null,
    summary: listing?.summary ?? '',
    highlights: listing?.highlights ?? [],
    media: listing?.media ?? [],
    propertyAddress: listing?.propertyAddress ?? null,
    propertyFacts: listing?.propertyFacts ?? [],
  } as const;

  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">{c.intro}</p>
      </div>
      {outcome ? (
        <p role="status" className={`rounded-md border px-3 py-2 text-sm ${outcome.tone === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900'}`}>
          {outcome.text}
        </p>
      ) : null}

      {listing && link ? (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3 pt-6 text-sm">
            <Badge variant={STATUS_VARIANT[listing.status] ?? 'neutral'}>{(c.statuses as Readonly<Record<string, string>>)[listing.status] ?? listing.status}</Badge>
            <span className="font-mono text-xs">{link}</span>
            <CopyButton text={link} label={c.link.copy} />
            {listing.status === 'PUBLISHED' ? (
              <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-ink underline">
                {c.link.open} <ExternalLink aria-hidden className="h-3.5 w-3.5" />
              </a>
            ) : null}
            <Link href={`/preview/listing/${dealId}`} target="_blank" className={`${buttonVariants({ size: 'sm', variant: 'outline' })} inline-flex items-center gap-1`}>
              <Eye aria-hidden className="h-4 w-4" /> {c.link.preview}
            </Link>
            <span className="ml-auto flex gap-2">
              {listing.status !== 'PUBLISHED' ? (
                <form action={setListingStatus.bind(null, dealId, 'PUBLISHED')}>
                  <Button type="submit" size="sm">{listing.status === 'CLOSED' ? c.link.reopen : c.link.publish}</Button>
                </form>
              ) : (
                <form action={setListingStatus.bind(null, dealId, 'DRAFT')}>
                  <Button type="submit" size="sm" variant="outline">{c.link.unpublish}</Button>
                </form>
              )}
              {listing.status !== 'CLOSED' ? (
                <form action={setListingStatus.bind(null, dealId, 'CLOSED')}>
                  <Button type="submit" size="sm" variant="outline">{c.link.close}</Button>
                </form>
              ) : null}
            </span>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{listing ? c.teaser.titleExisting : c.teaser.titleNew}</CardTitle>
            <CardDescription>{c.teaser.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={saveListing.bind(null, dealId)} className="flex flex-col gap-3">
              <fieldset className="flex flex-col gap-2 text-sm">
                <legend className="mb-1 font-medium">{c.teaser.showCompany}</legend>
                <label className="flex items-center gap-2">
                  <input type="radio" name="visibility" value="ANONYMOUS" defaultChecked={draft.visibility === 'ANONYMOUS'} /> {c.teaser.anonymous}
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name="visibility" value="NAMED" defaultChecked={draft.visibility === 'NAMED'} /> {c.teaser.named}
                </label>
              </fieldset>
              <Field label={c.teaser.codename} hint={c.teaser.codenameHint}>
                <input name="codename" required maxLength={80} defaultValue={draft.codename} className={inputClass} />
              </Field>
              <Field label={c.teaser.publicName} hint={c.teaser.publicNameHint}>
                <input name="publicName" maxLength={160} defaultValue={draft.publicName ?? ''} className={inputClass} />
              </Field>
              <Field label={c.teaser.headline}>
                <input name="headline" required maxLength={160} defaultValue={draft.headline} className={inputClass} placeholder={c.teaser.headlinePlaceholder} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={c.teaser.sector}>
                  <input name="sector" maxLength={80} defaultValue={draft.sector ?? ''} className={inputClass} />
                </Field>
                <Field label={c.teaser.region}>
                  <input name="region" maxLength={80} defaultValue={draft.region ?? ''} className={inputClass} />
                </Field>
                <Field label={c.teaser.size} hint={c.teaser.sizeHint}>
                  <input name="sizeBand" maxLength={80} defaultValue={draft.sizeBand ?? ''} className={inputClass} />
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label={c.teaser.askingFrom}>
                  <input name="askingLow" inputMode="decimal" defaultValue={draft.asking?.low ?? ''} className={inputClass} />
                </Field>
                <Field label={c.teaser.askingTo}>
                  <input name="askingHigh" inputMode="decimal" defaultValue={draft.asking?.high ?? ''} className={inputClass} />
                </Field>
                <Field label={c.teaser.currency}>
                  <input name="askingCurrency" maxLength={3} defaultValue={draft.asking?.currency ?? currency} className={inputClass} />
                </Field>
              </div>
              <Field label={c.teaser.summary}>
                <textarea name="summary" rows={5} maxLength={2000} defaultValue={draft.summary} className={inputClass} />
              </Field>
              <Field label={c.teaser.highlights} hint={c.teaser.highlightsHint}>
                <textarea name="highlights" rows={4} defaultValue={draft.highlights.join('\n')} className={inputClass} />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="indexable" defaultChecked={listing?.indexable ?? false} /> {c.teaser.indexable}
              </label>
              <Button type="submit">{listing ? c.teaser.save : c.teaser.create}</Button>
            </form>
          </CardContent>
        </Card>
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="text-base">{c.teaser.previewTitle}</CardTitle>
            <CardDescription>{c.teaser.previewDescription}</CardDescription>
          </CardHeader>
          <CardContent>{listing ? <Teaser c={t.m.publicListing.teaser} listing={draft} imageHref={(id) => `/deals/${dealId}/listing/media/${id}`} /> : <p className="text-sm text-muted-foreground">{c.teaser.previewEmpty}</p>}</CardContent>
        </Card>
      </div>

      {listing ? <PropertyCard dealId={dealId} listing={listing} lookupAddress={lookupAddress} lookupCountry={lookupCountry} lookup={lookup} t={t} /> : null}

      {listing ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.media.title}</CardTitle>
            <CardDescription>{c.media.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <MediaEditor dealId={dealId} media={listing.media} t={t} />
          </CardContent>
        </Card>
      ) : null}

      {listing ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.requests.title}</CardTitle>
          </CardHeader>
          <CardContent>
            {interests.kind === 'ok' ? (
              <>
                <Requests dealId={dealId} items={interests.data.items} t={t} />
                <Pager label={c.requests.pagerLabel} base={`/deals/${dealId}/listing`} links={pagerLinks({ ...interests.data, itemCount: interests.data.items.length }, readPage(query, 'requests'), keepParams(query), 'requests')} />
              </>
            ) : (
              <ApiState result={interests} />
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
