import Link from 'next/link';
import { EN, type I18n } from '../../../../lib/i18n';
import type { EvidencePager } from './filters';

/** "51–100 of 342" with Previous and Next; an unavailable direction is shown disabled, never hidden. */
export function EvidencePagerNav({ pager, base, t = EN }: { pager: EvidencePager; base: string; t?: I18n }) {
  const c = t.m.dealsHub.evidencePager;
  if (!pager.windowLabel) return null;
  const href = (query: string) => (query ? `${base}?${query}` : base);
  return (
    <nav aria-label={c.label} className="flex flex-wrap items-center gap-4 text-sm">
      <span className="text-muted-foreground" data-numeric>
        {pager.windowLabel}
      </span>
      {pager.previous !== null ? (
        <Link href={href(pager.previous)} className="font-medium hover:underline">
          {c.previous}
        </Link>
      ) : (
        <span aria-disabled="true" className="cursor-not-allowed text-muted-foreground/60">
          {c.previous}
        </span>
      )}
      {pager.next !== null ? (
        <Link href={href(pager.next)} className="font-medium hover:underline">
          {c.next}
        </Link>
      ) : (
        <span aria-disabled="true" className="cursor-not-allowed text-muted-foreground/60">
          {c.next}
        </span>
      )}
    </nav>
  );
}
