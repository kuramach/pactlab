import type { ListingView } from '@pactlab/contracts';
import { isUuid } from '@pactlab/domain';
import { Card, CardContent } from '@pactlab/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getI18n } from '../../../../lib/i18n/server';
import { apiGet } from '../../../(app)/deals/_lib/api';
import { ListingPage, RequestForm } from '../../../listings/_lib/listing-page';

export const dynamic = 'force-dynamic';
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).m.publicListing.preview.pageTitle, robots: { index: false, follow: false } };
}

/**
 * The seller's full-page preview of their public page, exactly as a visitor sees it, also
 * while it is a draft. Only the seller's team can open it (the API decides); the form is off.
 */
export default async function ListingPreviewPage({ params }: { params: Promise<{ dealId: string }> }) {
  const { dealId } = await params;
  if (!isUuid(dealId)) notFound();
  const c = (await getI18n()).m.publicListing;
  const result = await apiGet<{ listing: ListingView | null }>(`/v1/deals/${dealId}/listing`);
  if (result.kind !== 'ok' || !result.data.listing) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-muted/40 p-6">
        <Card className="max-w-md">
          <CardContent className="pt-6 text-sm">
            {c.preview.nothing} <Link href={`/deals/${dealId}/listing`} className="text-indigo-ink underline">{c.preview.backToPage}</Link>
          </CardContent>
        </Card>
      </main>
    );
  }
  const listing = result.data.listing;
  const banner = (
    <div role="status" className="flex flex-wrap items-center justify-center gap-3 bg-amber-100 px-4 py-2 text-sm text-amber-950">
      <strong>{listing.status === 'PUBLISHED' ? c.preview.published : c.preview.notPublished}</strong>
      <Link href={`/deals/${dealId}/listing`} className="underline">
        {c.preview.backToEditing}
      </Link>
    </div>
  );
  return (
    <ListingPage c={c} listing={listing} imageHref={(id) => `/deals/${dealId}/listing/media/${id}`} banner={banner}>
      <RequestForm c={c.form} intents={c.intents} disabled />
    </ListingPage>
  );
}
