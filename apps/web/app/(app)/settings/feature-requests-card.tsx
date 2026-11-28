import { buttonVariants, Card, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { I18n } from '../../../lib/i18n';

/** Settings → Your feature requests (T-176): a link to what the person asked for in the help chat and where each stands. */
export function FeatureRequestsCard({ t }: { t: I18n }) {
  const words = t.m.featureRequests;
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <CardTitle>{words.title}</CardTitle>
          <CardDescription>{words.description}</CardDescription>
        </div>
        <Link href="/settings/feature-requests" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          {words.seeAll} <ArrowRight aria-hidden className="h-4 w-4" />
        </Link>
      </CardHeader>
    </Card>
  );
}
