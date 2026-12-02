import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@pactlab/ui';
import type { FieldProvenance, ProfileField } from '@pactlab/domain';
import type { I18n } from '../../../../../lib/i18n';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { acceptProfile, checkProfile, findPhotos, populateProfile } from './actions';

interface Accepted {
  value: string;
  basis: 'RECORD' | 'EDITED' | 'ENTERED';
  provenance: FieldProvenance | null;
}
interface Photo {
  index: number;
  kind: 'STREET_VIEW' | 'PLACES';
  source: string;
  capturedOn: string | null;
  attribution: string | null;
  attributionUri: string | null;
  alt: string;
}
interface ProfileView {
  address: string | null;
  addressFrom: 'PACT' | 'LISTING' | null;
  metadata: { offered: boolean; note: string | null; available: boolean; source: string | null };
  photos: { available: boolean; offered: boolean; source: string | null; items: Photo[]; placeName: string | null; fetchedAt: string | null };
  referenceLabel: string;
  status: 'EMPTY' | 'PROPOSED' | 'ACCEPTED';
  proposed: ProfileField[];
  proposedFetchedAt: string | null;
  accepted: Record<string, Accepted>;
  acceptedAt: string | null;
  contradictions: { key: string; statement: string; rationale: string }[];
}

const outcomeMessages = (t: I18n, outcome: string | undefined): Record<string, string> => {
  const checked = outcome?.match(/^ok-checked-(\d+)$/);
  const c = t.m.property;
  if (checked) return { [checked[0]]: checked[1] === '0' ? c.checked.none : t.plural(Number(checked[1]), c.checked.some) };
  return c.outcomes;
};
const inputClass = 'w-full rounded-md border border-border bg-background px-2 py-1 text-sm';
const ABSENT = new Set(['NOT_IN_PUBLIC_RECORD', 'NOT_PUBLISHED_NON_DISCLOSURE']);
const day = (t: I18n, iso: string | null) => (iso ? t.date(iso) : null);

/** Where a value came from, on every row it appears: the source, the record's own id and when it was fetched. */
function Provenance({ label, provenance, t }: { label: string; provenance: FieldProvenance; t: I18n }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <Badge variant="draft">{label}</Badge>
      {t.fill(t.m.property.provenance, { source: provenance.source, id: provenance.recordId, date: day(t, provenance.fetchedAt) ?? '' })}
    </span>
  );
}

/**
 * The multifamily property profile (T-188, ADR 0062): the public record proposed from the property's address
 * for the buyer team to review, edit and accept; Street View and Places photos for context. Third-party
 * reference data, never evidence: a seller document wins, and a contradiction is raised, not resolved here.
 */
export default async function PropertyPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.property;
  const { dealId } = await params;
  const raw = (await searchParams)['outcome'];
  const outcome = typeof raw === 'string' ? raw : undefined;
  const result = await apiGet<ProfileView>(`/v1/deals/${dealId}/property-profile`);
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const view = result.data;
  const label = view.referenceLabel;
  const acceptedKeys = Object.keys(view.accepted);

  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <OutcomeBanner outcome={outcome} messages={outcomeMessages(t, outcome)} t={t} />
      <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
        <strong>{label}.</strong> {c.lead}
      </p>

      <Card>
        <CardHeader>
          <CardTitle>{c.address.title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <form action={populateProfile.bind(null, dealId)} className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-72 flex-1 flex-col gap-1 text-xs font-medium">
              {c.address.label}
              <input name="address" defaultValue={view.address ?? ''} placeholder={c.address.placeholder} maxLength={200} className={inputClass} />
            </label>
            <Button type="submit" size="sm" disabled={!view.metadata.offered || !view.metadata.available}>
              {view.status === 'EMPTY' ? c.address.fill : c.address.again}
            </Button>
          </form>
          {view.metadata.note ? <p className="text-sm text-muted-foreground">{view.metadata.note}</p> : null}
          {!view.metadata.available ? <p className="text-sm text-muted-foreground">{c.address.notSetUp}</p> : null}
          {view.proposedFetchedAt ? <p className="text-xs text-muted-foreground">{t.fill(c.address.fetched, { date: day(t, view.proposedFetchedAt) ?? '', source: view.metadata.source ?? c.address.defaultSource })}</p> : null}
        </CardContent>
      </Card>

      {view.proposed.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{c.review.title}</CardTitle>
          </CardHeader>
          <CardContent>
            <form action={acceptProfile.bind(null, dealId)} className="flex flex-col gap-3">
              <ul className="flex flex-col divide-y divide-border">
                {view.proposed.map((field) => {
                  const kept = view.accepted[field.key];
                  const absent = ABSENT.has(field.status);
                  return (
                    <li key={field.key} className="grid gap-2 py-3 sm:grid-cols-[auto_12rem_1fr]">
                      <input type="checkbox" name={`keep:${field.key}`} defaultChecked={!absent && !kept} aria-label={t.fill(c.review.accept, { label: field.label })} className="mt-2" />
                      <span className="pt-1 text-sm font-medium">{field.label}</span>
                      <span className="flex flex-col gap-1">
                        {absent ? (
                          <>
                            <span className="text-sm italic text-muted-foreground">{field.value}</span>
                            <input name={`value:${field.key}`} placeholder={c.review.absentPlaceholder} maxLength={500} className={inputClass} aria-label={t.fill(c.review.ownValue, { label: field.label })} />
                          </>
                        ) : (
                          <input name={`value:${field.key}`} defaultValue={kept?.value ?? field.value} maxLength={500} className={inputClass} aria-label={field.label} />
                        )}
                        <Provenance label={label} provenance={field.provenance} t={t} />
                        {kept ? (
                          <span className="text-xs">
                            <Badge variant="reviewed">{c.review.accepted}{kept.basis === 'EDITED' ? c.review.edited : kept.basis === 'ENTERED' ? c.review.entered : ''}</Badge> {kept.value}
                          </span>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <div>
                <Button type="submit" size="sm">
                  {c.review.submit}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {acceptedKeys.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{c.profile.title}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[12rem_1fr]">
              {view.proposed
                .filter((field) => view.accepted[field.key])
                .map((field) => {
                  const kept = view.accepted[field.key] as Accepted;
                  return (
                    <div key={field.key} className="contents">
                      <dt className="text-sm font-medium">{field.label}</dt>
                      <dd className="flex flex-col text-sm">
                        {kept.value}
                        {kept.provenance ? <Provenance label={label} provenance={kept.provenance} t={t} /> : <span className="text-xs text-muted-foreground">{c.profile.enteredByTeam}</span>}
                      </dd>
                    </div>
                  );
                })}
            </dl>
            {view.contradictions.length > 0 ? (
              <div role="alert" className="flex flex-col gap-1 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900">
                <strong>{c.profile.disagrees}</strong>
                {view.contradictions.map((found) => (
                  <p key={found.key}>{found.rationale}</p>
                ))}
              </div>
            ) : null}
            <form action={checkProfile.bind(null, dealId)}>
              <Button type="submit" size="sm" variant="outline">
                {c.profile.check}
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{c.photos.title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">{c.photos.note}</p>
          {view.photos.items.length > 0 ? (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {view.photos.items.map((photo) => (
                <li key={photo.index} className="flex flex-col gap-1">
                  <img src={`/deals/${dealId}/property/photos/${photo.index}`} alt={photo.alt} loading="lazy" className="aspect-[8/5] w-full rounded-md border border-border object-cover" />
                  <span className="text-xs text-muted-foreground">
                    {photo.source}
                    {photo.capturedOn ? t.fill(c.photos.captured, { date: photo.capturedOn }) : ''}
                    {photo.attribution ? (
                      <>
                        {' '}
                        {c.photos.photoBy}{photo.attributionUri ? <a href={photo.attributionUri} rel="noreferrer noopener" target="_blank" className="underline">{photo.attribution}</a> : photo.attribution}
                      </>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{view.photos.fetchedAt ? c.photos.none : c.photos.noneYet}</p>
          )}
          {view.photos.items.length > 0 ? <p className="text-xs text-muted-foreground">{t.fill(c.photos.credit, { of: view.photos.placeName ? t.fill(c.photos.of, { place: view.photos.placeName }) : '', source: view.photos.source ?? c.photos.defaultSource, found: view.photos.fetchedAt ? t.fill(c.photos.found, { date: day(t, view.photos.fetchedAt) ?? '' }) : '' })}</p> : null}
          <form action={findPhotos.bind(null, dealId)}>
            <Button type="submit" size="sm" variant="outline" disabled={!view.address || !view.photos.offered}>
              {view.photos.items.length > 0 ? c.photos.again : c.photos.find}
            </Button>
            {!view.photos.available ? <span className="ml-2 text-xs text-muted-foreground">{c.photos.notSetUp}</span> : null}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
