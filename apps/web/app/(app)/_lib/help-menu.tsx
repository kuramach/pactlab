'use client';

import { Button } from '@pactlab/ui';
import { Bug, CircleHelp, MessageCircleQuestion, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Messages } from '../../../lib/i18n';
import { OPEN_BUG_REPORT_EVENT } from './bugs/bug-reporter';
import { OPEN_HELP_EVENT, OPEN_WHATS_NEW_EVENT } from './corner-events';

export type HelpMenuCopy = Messages['appShell']['helpMenu'];

/**
 * On a phone (below 640 px) the three corner buttons (help, What's new, report a bug) would sit over the content, so
 * they hide and this one "?" button takes their place (T-213a, UX review D). Each item opens the same panel its own
 * button opens on a wider screen; nothing about those panels changes.
 */
export function HelpMenu({ copy, help, whatsNew }: { copy: HelpMenuCopy; help: boolean; whatsNew: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const choose = (event: string) => {
    setOpen(false);
    window.dispatchEvent(new CustomEvent(event, { detail: null }));
  };

  return (
    <div ref={root} className="sm:hidden">
      <button
        type="button"
        aria-label={copy.button}
        title={copy.button}
        aria-expanded={open}
        aria-controls="help-menu"
        onClick={() => setOpen(!open)}
        className="fixed bottom-4 right-4 z-30 flex h-11 w-11 items-center justify-center rounded-full bg-navy text-white shadow-lg ring-1 ring-white/20 hover:bg-navy/90 focus:outline-none focus:ring-2 focus:ring-indigo"
      >
        <CircleHelp aria-hidden className="h-5 w-5" />
      </button>
      {open ? (
        <div id="help-menu" role="group" aria-label={copy.button} className="fixed bottom-20 right-4 z-40 flex w-[min(18rem,calc(100vw-2rem))] flex-col gap-1 rounded-xl bg-card p-2 shadow-xl ring-1 ring-border">
          {help ? (
            <Button type="button" variant="ghost" className="justify-start" onClick={() => choose(OPEN_HELP_EVENT)}>
              <MessageCircleQuestion aria-hidden className="h-4 w-4" /> {copy.help}
            </Button>
          ) : null}
          {whatsNew ? (
            <Button type="button" variant="ghost" className="justify-start" onClick={() => choose(OPEN_WHATS_NEW_EVENT)}>
              <Sparkles aria-hidden className="h-4 w-4" /> {copy.whatsNew}
            </Button>
          ) : null}
          <Button type="button" variant="ghost" className="justify-start" onClick={() => choose(OPEN_BUG_REPORT_EVENT)}>
            <Bug aria-hidden className="h-4 w-4" /> {copy.bug}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
