'use client';

import { ProviderLogo } from '@pactlab/ui/connectors';
import { useState } from 'react';
import type { ConnectorGroupView } from '../lib/connectors';

interface Labels {
  readonly filterLabel: string;
  readonly all: string;
  readonly methods: Readonly<Record<string, string>>;
  readonly statuses: Readonly<Record<string, string>>;
}

/** Status in words, never colour alone. */
const STATUS_STYLE: Readonly<Record<string, string>> = {
  live: 'bg-indigo text-navy',
  synthetic: 'border border-foreground/20 text-foreground/70',
  export: 'border border-foreground/20 bg-mist text-foreground',
};

/**
 * Every connector by category (T-214i): a compact list with each provider's logo where its guidelines allow one, a
 * filter by category in the pricing page's radio-group look. Every group is in the built page; the filter only hides.
 */
export function ConnectorList({ groups, labels }: { groups: readonly ConnectorGroupView[]; labels: Labels }) {
  const [shown, setShown] = useState<string>('all');
  const choices = [{ id: 'all', title: labels.all }, ...groups.map((group) => ({ id: group.id, title: group.title }))];
  return (
    <div className="flex flex-col gap-12">
      <fieldset>
        <legend className="sr-only">{labels.filterLabel}</legend>
        <div className="flex flex-wrap gap-1 rounded-3xl border border-foreground/10 bg-mist p-1">
          {choices.map((choice) => (
            <label
              key={choice.id}
              className="relative inline-flex min-h-10 cursor-pointer items-center rounded-full px-4 text-sm font-bold text-foreground has-[:checked]:bg-navy has-[:checked]:text-white dark:has-[:checked]:bg-indigo dark:has-[:checked]:text-navy has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-indigo"
            >
              <input type="radio" name="connector-category" value={choice.id} checked={shown === choice.id} onChange={() => setShown(choice.id)} className="sr-only" />
              {choice.title}
            </label>
          ))}
        </div>
      </fieldset>
      {groups.map((group) => (
        <section key={group.id} id={`connectors-${group.id}`} aria-labelledby={`connectors-${group.id}-title`} hidden={shown !== 'all' && shown !== group.id}>
          <h3 id={`connectors-${group.id}-title`} className="text-xl font-bold text-foreground">
            {group.title}
          </h3>
          <p className="mt-1 text-slate-text">{group.body}</p>
          <ul className="mt-4 divide-y divide-foreground/10 border-y border-foreground/10">
            {group.rows.map((row) => (
              <li key={row.id} data-connector={row.id} className="grid grid-cols-[1.5rem_1fr] items-start gap-x-4 gap-y-1 py-3 md:grid-cols-[1.5rem_12rem_1fr_auto] md:items-center">
                <span className="flex h-6 w-6 items-center justify-center">{row.mark ? <ProviderLogo mark={row.mark} colour={row.colour} className="h-5 w-5" /> : null}</span>
                <span className="font-bold text-foreground">{row.name}</span>
                <span className="col-start-2 text-sm text-slate-text md:col-start-auto">{row.proves}</span>
                <span className="col-start-2 flex flex-wrap items-center gap-2 text-xs md:col-start-auto md:justify-end">
                  <span className="text-slate-text">{labels.methods[row.method]}</span>
                  <span className={`inline-flex shrink-0 rounded-full px-3 py-1 font-bold ${STATUS_STYLE[row.status] ?? ''}`}>{labels.statuses[row.status]}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
