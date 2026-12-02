'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, type ButtonProps } from './button';
import { cn } from '../utils';

/**
 * A button for an action that cannot be undone (T-213b item 16, the stage track's confirmation look): the first
 * click opens a small panel with the question, a line on what follows, and **confirm** / **cancel**; only the confirm
 * button submits. Put it inside the form it submits, so the form's other fields (a reason) go with it. Nothing
 * irreversible happens on one click.
 */
export function ConfirmButton({
  label,
  prompt,
  note,
  confirm,
  cancel,
  variant = 'ghost',
  size = 'sm',
  className,
}: {
  /** The button that opens the question, e.g. "Pass on this pact". */
  label: string;
  /** The question, e.g. "Pass on this pact?". */
  prompt: string;
  /** What follows, e.g. "Your access ends and you cannot bid again." */
  note?: string;
  /** The submitting button, e.g. "Pass". */
  confirm: string;
  cancel: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  // The question takes the focus, so a keyboard user answers it next; cancelling gives it back to the button.
  useEffect(() => {
    if (!opened) return;
    wrap.current?.querySelector<HTMLButtonElement>(open ? 'button[type="submit"]' : 'button')?.focus();
  }, [open, opened]);
  return <span ref={wrap} className="contents">{open ? question() : opener()}</span>;

  function opener() {
    return (
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        aria-haspopup="true"
        onClick={() => {
          setOpened(true);
          setOpen(true);
        }}
      >
        {label}
      </Button>
    );
  }

  function question() {
    return (
      <div role="group" aria-label={prompt} data-confirm="" className={cn('flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm', className)}>
        <span className="font-semibold">{prompt}</span>
        {note ? <span className="w-full text-xs text-muted-foreground">{note}</span> : null}
        <Button type="submit" size="sm" variant="destructive">
          {confirm}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>
          {cancel}
        </Button>
      </div>
    );
  }
}
