'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from './button';
import { cn } from '../utils';

export interface StageTrackStage {
  key: string;
  label: string;
}

/** What moving a stage needs: the action, the confirmation's words and the form field the stage is sent in. */
export interface StageTrackMove {
  /** A form action (a server action in the app): receives `field` = the stage chosen. */
  action: (formData: FormData) => void | Promise<void>;
  /** The question before moving, with `{stage}` for the stage's name, e.g. "Move this pact to {stage}?". */
  prompt: string;
  /** The confirming button, e.g. "Move". */
  confirm: string;
  cancel: string;
  /** The form field the stage is sent in; `stage` by default. */
  field?: string;
  /** A line under the question for some stages, by stage key, e.g. what closing does. */
  notes?: Readonly<Record<string, string>>;
}

/**
 * One stage track (T-213a, approved by Kumar 2026-12-01 from the UX review's mock A2): every stage in order, the
 * current one filled, earlier ones marked done. On a dark header (`tone="dark"`, the pact header) or a light page.
 * With `move`, a person who may move the pact clicks a stage and confirms it in a small panel; nothing moves on one
 * click. Without `move` the track is read only. The stage logic itself is the caller's and is unchanged.
 */
export function StageTrack({
  label,
  stages,
  current,
  title,
  move,
  tone = 'dark',
  className,
}: {
  /** The list's accessible name, e.g. "Stage". */
  label: string;
  stages: readonly StageTrackStage[];
  current: string;
  /** A hint on the track, e.g. the phase the stage belongs to. */
  title?: string;
  move?: StageTrackMove;
  tone?: 'dark' | 'light';
  className?: string;
}) {
  const [chosen, setChosen] = useState<StageTrackStage | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // The confirmation takes the focus, so a keyboard user answers it next.
  useEffect(() => {
    if (chosen) formRef.current?.querySelector<HTMLButtonElement>('button[type="submit"]')?.focus();
  }, [chosen]);
  const question = (stage: StageTrackStage) => move?.prompt.replace('{stage}', stage.label) ?? '';
  const at = stages.findIndex((stage) => stage.key === current);
  const dark = tone === 'dark';
  const pill = 'inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold whitespace-nowrap';
  return (
    <div className={cn('flex flex-col gap-2', className)} title={title}>
      <ol aria-label={label} className="flex flex-wrap items-center gap-1.5">
        {stages.map((stage, index) => {
          const isCurrent = index === at;
          const done = at >= 0 && index < at;
          const look = isCurrent
            ? 'bg-indigo font-bold text-navy'
            : done
              ? dark
                ? 'border border-white/25 bg-white/10 text-white/85'
                : 'border border-border bg-secondary text-foreground'
              : dark
                ? 'border border-white/25 text-white/70'
                : 'border border-border text-muted-foreground';
          return (
            <li key={stage.key} aria-current={isCurrent ? 'step' : undefined} className="flex items-center gap-1.5">
              {index > 0 ? <span aria-hidden className={cn('h-px w-3', dark ? 'bg-white/25' : 'bg-border')} /> : null}
              {move && !isCurrent ? (
                <button
                  type="button"
                  aria-expanded={chosen?.key === stage.key}
                  onClick={() => setChosen(chosen?.key === stage.key ? null : stage)}
                  className={cn(pill, look, 'cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo', dark ? 'hover:bg-white/15' : 'hover:bg-muted')}
                >
                  {stage.label}
                </button>
              ) : (
                <span className={cn(pill, look)}>{stage.label}</span>
              )}
            </li>
          );
        })}
      </ol>
      {move && chosen ? (
        <form
          ref={formRef}
          action={move.action}
          role="group"
          aria-label={question(chosen)}
          className={cn('flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm', dark ? 'bg-white/10 text-white' : 'border border-border bg-card')}
        >
          <input type="hidden" name={move.field ?? 'stage'} value={chosen.key} />
          <span className="font-semibold">{question(chosen)}</span>
          {move.notes?.[chosen.key] ? <span className={cn('w-full text-xs', dark ? 'text-white/70' : 'text-muted-foreground')}>{move.notes[chosen.key]}</span> : null}
          <Button type="submit" size="sm">
            {move.confirm}
          </Button>
          <Button type="button" size="sm" variant={dark ? 'secondary' : 'outline'} onClick={() => setChosen(null)}>
            {move.cancel}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
