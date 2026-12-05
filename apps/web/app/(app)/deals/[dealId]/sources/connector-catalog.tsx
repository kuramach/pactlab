import { Badge, buttonVariants, ConnectorCard, connectorMark, ProviderButton } from '@pactlab/ui';
import Link from 'next/link';
import type { I18n } from '../../../../../lib/i18n';
import type { CollectGroup, CollectRow, CollectView } from '../../_lib/connector-collect';

const STATUS_VARIANT = { live: 'calculation', soon: 'draft', export: 'neutral' } as const;

function Action({ row, t }: { row: CollectRow; t: I18n }) {
  const c = t.m.sources.connectors;
  const { entry, action } = row;
  if (action.kind === 'connect' || action.kind === 'import') {
    const label = t.fill(action.kind === 'connect' ? c.connect : c.importIt, { name: entry.name });
    // The provider's own button wherever it has a brand row (T-203); a plain outline link otherwise.
    return entry.brand ? (
      <ProviderButton href={action.href} provider={entry.brand} action="connect" size="sm" locale={t.locale} label={label} />
    ) : (
      <Link href={action.href} className={buttonVariants({ size: 'sm', variant: 'outline' })}>
        {label}
      </Link>
    );
  }
  if (action.kind === 'waiting') {
    // Said in words, never a dead button (T-213a): coming soon, live once Pactlab's key is loaded.
    return (
      <p className="text-small text-muted-foreground">
        {t.fill(c.waiting, { name: entry.name })}{' '}
        {action.href ? (
          <Link href={action.href} className="font-semibold text-indigo-ink hover:underline">
            {c.trySynthetic}
          </Link>
        ) : null}
      </p>
    );
  }
  return <p className="text-small text-muted-foreground">{c.none}</p>;
}

function Groups({ groups, t }: { groups: readonly CollectGroup[]; t: I18n }) {
  const c = t.m.sources.connectors;
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <div key={group.category} className="flex flex-col gap-2">
          <h4 className="text-label font-bold uppercase tracking-wide text-muted-foreground">{c.categories[group.category]}</h4>
          <ul aria-label={t.fill(c.list, { category: c.categories[group.category] })} className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {group.rows.map((row) => (
              <li key={row.entry.id}>
                <ConnectorCard
                  name={row.entry.name}
                  mark={connectorMark(row.entry)}
                  badges={
                    <>
                      <Badge variant={STATUS_VARIANT[row.status]}>{c.statuses[row.status]}</Badge>
                      {row.connected === null ? null : <Badge variant={row.connected ? 'calculation' : 'neutral'}>{row.connected ? c.connected : c.notConnected}</Badge>}
                    </>
                  }
                  proves={c.proves[row.entry.id] ?? row.entry.proves}
                  detail={row.entry.level === null ? null : t.fill(c.trust, { level: row.entry.level })}
                  action={<Action row={row} t={t} />}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * Every connector Pactlab supports, in the Collect step (T-213g): the pact's industry first, then the rest, folded.
 * The same `SHOWN_CONNECTORS` the site's `/connectors` page reads, so neither can list a connector the product lacks.
 */
export function ConnectorCatalog({ view, industry, t }: { view: CollectView; industry: string | null; t: I18n }) {
  const c = t.m.sources.connectors;
  return (
    <section id="connectors" aria-labelledby="connectors-title" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="connectors-title" className="text-section font-bold tracking-tight">
          {c.title}
        </h2>
        <p className="text-small text-muted-foreground">{c.body}</p>
      </div>
      <h3 className="text-body font-semibold">{industry ? t.fill(c.forPact, { industry }) : c.forAny}</h3>
      <Groups groups={view.forPact} t={t} />
      {view.others.length > 0 ? (
        <details className="rounded-lg border border-border p-4">
          <summary className="cursor-pointer text-body font-semibold">{c.others}</summary>
          <div className="pt-4">
            <Groups groups={view.others} t={t} />
          </div>
        </details>
      ) : null}
    </section>
  );
}
