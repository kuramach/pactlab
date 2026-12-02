import type { ReactNode } from 'react';
import { buttonVariants } from './button';
import { cn } from '../utils';

/** Where the next step's one button goes. */
export interface NextStepAction {
  readonly href: string;
  readonly label: string;
}

/**
 * One next step (T-213c, approved by Kumar 2026-12-01 from the UX review's mock A2): a small label, what to do now
 * in a sentence, and one primary button. The caller chooses the step from the pact's state; this only draws it. On the
 * navy pact header (`tone="dark"`) or a light page (the home's "Needs you today").
 */
export function NextStep({
  label,
  title,
  detail,
  action,
  tone = 'dark',
  className,
}: {
  /** The small label above, e.g. "Next step". */
  label: string;
  /** What to do now, e.g. "Review 3 findings". */
  title: ReactNode;
  /** One line of why, under the title. */
  detail?: ReactNode;
  action: NextStepAction;
  tone?: 'dark' | 'light';
  className?: string;
}) {
  const dark = tone === 'dark';
  return (
    <section
      aria-label={label}
      className={cn(
        'flex min-w-0 flex-col gap-2 rounded-xl p-4 sm:w-72',
        dark ? 'border border-white/15 bg-white/5 text-white' : 'border border-indigo/30 bg-secondary/60 text-foreground',
        className,
      )}
    >
      <p className={cn('text-[0.7rem] font-bold uppercase tracking-widest', dark ? 'text-white/65' : 'text-indigo-ink')}>{label}</p>
      <p className="text-sm font-bold leading-snug">{title}</p>
      {detail ? <p className={cn('text-xs leading-relaxed', dark ? 'text-white/70' : 'text-muted-foreground')}>{detail}</p> : null}
      <a href={action.href} className={cn(buttonVariants({ size: 'sm' }), 'self-start')}>
        {action.label}
      </a>
    </section>
  );
}

/**
 * Who can see this (T-213c, approved by Kumar 2026-12-01 from mock A2): one line, with a link to who sees what. In the
 * pact header (`tone="dark"`, the whole pact) and at the top of every confidential tab (`tone="light"`, `confidential`).
 */
export function Visibility({
  children,
  link,
  confidential = false,
  tone = 'dark',
  className,
}: {
  /** The sentence, e.g. "Only your team sees this tab. The seller does not." */
  children: ReactNode;
  link?: NextStepAction;
  /** A lock for a tab only one side sees; an eye for the pact as a whole. */
  confidential?: boolean;
  tone?: 'dark' | 'light';
  className?: string;
}) {
  const dark = tone === 'dark';
  return (
    <p className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-sm', dark ? 'text-white/80' : 'text-muted-foreground', className)}>
      <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4 shrink-0 text-teal">
        {confidential ? (
          <>
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </>
        ) : (
          <>
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
          </>
        )}
      </svg>
      <span>{children}</span>
      {link ? (
        <a href={link.href} className={cn('font-semibold underline underline-offset-4', dark ? 'text-white hover:text-indigo' : 'text-indigo-ink')}>
          {link.label}
        </a>
      ) : null}
    </p>
  );
}
