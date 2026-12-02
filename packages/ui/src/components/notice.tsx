import type { ReactNode } from 'react';
import { cn } from '../utils';
import { TYPE_SCALE } from './type-scale';

export type NoticeTone = 'info' | 'warning' | 'success' | 'error';

const TONES: Record<NoticeTone, { box: string; icon: string }> = {
  info: { box: 'border-indigo/30 bg-mist text-foreground', icon: 'text-indigo-ink' },
  warning: { box: 'border-amber-300 bg-amber-50 text-amber-950', icon: 'text-amber-700' },
  success: { box: 'border-emerald-200 bg-emerald-50 text-emerald-950', icon: 'text-emerald-700' },
  error: { box: 'border-red-200 bg-red-50 text-red-950', icon: 'text-destructive' },
};

/** Each tone has its own shape, so the colour is never the only sign of what kind of notice it is. */
function ToneIcon({ tone }: { tone: NoticeTone }) {
  const shape: Record<NoticeTone, ReactNode> = {
    info: (
      <>
        <circle cx="10" cy="10" r="7.5" />
        <path d="M10 9v5M10 6.2v.1" />
      </>
    ),
    warning: (
      <>
        <path d="M10 2.8 18 17H2Z" />
        <path d="M10 8v4.2M10 14.6v.1" />
      </>
    ),
    success: (
      <>
        <circle cx="10" cy="10" r="7.5" />
        <path d="m6.6 10.2 2.3 2.3 4.6-4.8" />
      </>
    ),
    error: (
      <>
        <path d="M7 2.5h6l4.5 4.5v6L13 17.5H7L2.5 13V7Z" />
        <path d="m7.5 7.5 5 5M12.5 7.5l-5 5" />
      </>
    ),
  };
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className={cn('mt-0.5 h-4 w-4 shrink-0', TONES[tone].icon)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {shape[tone]}
    </svg>
  );
}

/**
 * The shared notice (T-213f, review item 20; docs/ui-patterns.md): one box for something a person should know on this
 * screen, in four tones. Info and warning are read politely (`status`); an error interrupts (`alert`). The outcome of
 * something the person just did stays the `OutcomeBanner`; a notice describes the state of the page.
 */
export function Notice({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: NoticeTone;
  title?: ReactNode;
  children?: ReactNode;
  /** One link or button that deals with it. */
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      data-notice={tone}
      className={cn('flex items-start gap-2 rounded-md border px-3 py-2', TYPE_SCALE.small, TONES[tone].box, className)}
    >
      <ToneIcon tone={tone} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
