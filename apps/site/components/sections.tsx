import Link from 'next/link';
import { Icon } from './icon';

/**
 * The site's section patterns, approved as a set by Kumar on 2026-12-01 (T-214 item 23, from the review's
 * mocks; `docs/ui-patterns.md`): a table, one example finding, the four steps, a compact link list and the
 * questions, collapsed. Pages pick from these instead of another grid of cards; words always come from the page.
 */

export type FactRow = {
  /** The row's name, in the first column. */
  label: string;
  /** What is true, in plain words. */
  value: string;
  /** Optional: where the row is proven (a page on this site). */
  link?: { href: string; label: string };
};

/** A two-column table: the checks a pack runs, the plans, the security facts. The first column names each row. */
export function FactTable({ columns, rows, caption }: { columns: readonly [string, string]; rows: readonly FactRow[]; caption?: string }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-foreground/10">
      <table className="w-full text-left">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead className="bg-navy text-white">
          <tr>
            <th scope="col" className="px-5 py-3 font-bold">
              {columns[0]}
            </th>
            <th scope="col" className="px-5 py-3 font-bold">
              {columns[1]}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label} className="border-t border-foreground/10 align-top even:bg-mist">
              <th scope="row" className="w-1/3 px-5 py-4 font-semibold">
                {row.label}
              </th>
              <td className="px-5 py-4 text-slate-text">
                {row.value}
                {row.link ? (
                  <>
                    {' '}
                    <Link href={row.link.href} className="font-semibold text-indigo-ink underline-offset-4 hover:underline">
                      {row.link.label}
                    </Link>
                  </>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type ExampleFindingWords = { label: string; severity: string; restsOn: string; becomes: string };

/** One example finding as a reviewer sees it: severity, title, what it rests on and what it becomes. On a navy band. */
export function ExampleFinding({
  title,
  evidence,
  term,
  high,
  words,
}: {
  title: string;
  evidence: string;
  term: string;
  /** High severity shows filled; anything lower, tinted. */
  high: boolean;
  words: ExampleFindingWords;
}) {
  return (
    <article className="flex max-w-3xl flex-col gap-4 rounded-2xl bg-card p-6 text-foreground md:p-8">
      <div className="flex items-center justify-between gap-3">
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${high ? 'bg-navy text-white' : 'bg-indigo/15 text-indigo-ink'}`}>{words.severity}</span>
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-text">{words.label}</span>
      </div>
      <h3 className="text-xl font-bold leading-snug">{title}</h3>
      <dl className="grid gap-3 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
        <dt className="flex items-center gap-2 font-semibold">
          <Icon name="Link2" className="h-4 w-4 text-indigo-ink" />
          {words.restsOn}
        </dt>
        <dd className="text-slate-text">{evidence}</dd>
        <dt className="flex items-center gap-2 font-semibold">
          <Icon name="Handshake" className="h-4 w-4 text-indigo-ink" />
          {words.becomes}
        </dt>
        <dd className="text-slate-text">{term}</dd>
      </dl>
    </article>
  );
}

/** A row on wide screens for each count the site uses; written out so Tailwind sees every class. */
const STEP_COLUMNS: Readonly<Record<number, string>> = { 3: 'md:grid-cols-3', 4: 'md:grid-cols-4', 5: 'md:grid-cols-2 lg:grid-cols-5' };

/**
 * Numbered steps (the diagram): indigo-bordered, one line each, on a navy band. The home page's four steps, and since
 * T-214f2 every numbered step list on the site (the connector flow's five, the partner program's three): one pattern.
 */
export function StepsDiagram({ steps }: { steps: readonly { title: string; body: string }[] }) {
  return (
    <ol className={`grid gap-5 ${STEP_COLUMNS[steps.length] ?? 'md:grid-cols-4'}`}>
      {steps.map((step, index) => (
        <li key={step.title} className="flex flex-col gap-2 rounded-2xl border border-indigo/60 bg-white/5 p-6">
          <span className="font-extrabold">
            <span className="mr-2 text-indigo">{index + 1}</span>
            {step.title}
          </span>
          <span className="leading-relaxed text-white/80">{step.body}</span>
        </li>
      ))}
    </ol>
  );
}

/** A compact link list in up to four columns (32 px rows), ending with an optional "all …" link. */
export function LinkList({ links, more }: { links: readonly { href: string; label: string }[]; more?: { href: string; label: string } }) {
  return (
    <ul className="grid gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
      {links.map((link) => (
        <li key={link.href}>
          <Link href={link.href} className="inline-flex min-h-8 items-center font-semibold hover:text-indigo-ink hover:underline">
            {link.label}
          </Link>
        </li>
      ))}
      {more ? (
        <li>
          <Link href={more.href} className="inline-flex min-h-8 items-center font-bold text-indigo-ink hover:underline">
            {more.label} →
          </Link>
        </li>
      ) : null}
    </ul>
  );
}

/** The questions, collapsed: each opens in place. FAQ structured data, where wanted, is the page's to add. */
export function Questions({ items }: { items: readonly { q: string; a: string }[] }) {
  return (
    <div className="flex max-w-3xl flex-col divide-y divide-foreground/10 rounded-2xl border border-foreground/10">
      {items.map((item) => (
        <details key={item.q} className="group p-5 [&_summary::-webkit-details-marker]:hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-bold">
            {item.q}
            <span aria-hidden className="text-indigo-ink transition-transform group-open:rotate-45">
              +
            </span>
          </summary>
          <p className="mt-3 leading-relaxed text-slate-text">{item.a}</p>
        </details>
      ))}
    </div>
  );
}
