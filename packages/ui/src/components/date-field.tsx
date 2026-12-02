'use client';

import { useEffect, useId, useRef, useState, type InputHTMLAttributes } from 'react';
import { zonedLocalToUtc, zoneLabel } from '../i18n';
import { cn } from '../utils';

/** The reader's date locale and time zone, as the app's i18n passes them (`t.clock`). */
export interface DateFieldClock {
  readonly dateLocale: string;
  readonly timeZone: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/**
 * What a typed date reads as in the reader's language: `1 Dec 2026` for a day, `1 Dec 2026, 14:30 CET` for a
 * `datetime-local` time (a wall-clock time in the reader's zone, the zone named). Empty for anything else.
 */
export function readBackDate(value: string, type: 'date' | 'datetime-local', clock: DateFieldClock): string {
  try {
    if (type === 'date') {
      if (!DAY.test(value)) return '';
      const day = new Date(`${value}T00:00:00Z`);
      return Number.isNaN(day.getTime()) ? '' : new Intl.DateTimeFormat(clock.dateLocale, { dateStyle: 'medium', timeZone: 'UTC' }).format(day);
    }
    if (!LOCAL.test(value)) return '';
    const wall = new Date(`${value}:00Z`);
    const at = zonedLocalToUtc(value, clock.timeZone);
    if (Number.isNaN(wall.getTime()) || !at) return '';
    // The wall time is already the reader's; format it as written and name the zone it is in.
    const text = new Intl.DateTimeFormat(clock.dateLocale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(wall);
    return `${text} ${zoneLabel(at, clock.timeZone, clock.dateLocale)}`;
  } catch {
    return '';
  }
}

export type DateFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange'> & {
  /** A day (`date`) or a time in the reader's zone (`datetime-local`). */
  type?: 'date' | 'datetime-local';
  /** The reader's clock (`t.clock`): the chosen day is read back in their language under the field. */
  clock: DateFieldClock;
  defaultValue?: string;
  /** Controlled value; pass with `onValueChange`. */
  value?: string;
  onValueChange?: (value: string) => void;
  /** Classes for the wrapper (grid placement, width). */
  wrapperClassName?: string;
};

/**
 * A typed date (T-213e2, review item C-5). The browser's own picker and keyboard are kept, so the field shows the
 * browser's pattern (`mm/dd/yyyy`); the chosen day is read back under it in the reader's language, so nobody has to
 * decode the pattern. Submits the same `YYYY-MM-DD` (or `YYYY-MM-DDTHH:mm`) the native field always did.
 */
export function DateField({ type = 'date', clock, defaultValue, value, onValueChange, wrapperClassName, className, ...rest }: DateFieldProps) {
  const [own, setOwn] = useState(defaultValue ?? '');
  const input = useRef<HTMLInputElement>(null);
  // A new default (a form action's returned values) or a form reset puts the field back; the read-back follows it.
  useEffect(() => setOwn(defaultValue ?? ''), [defaultValue]);
  useEffect(() => {
    const form = input.current?.form;
    if (!form) return undefined;
    const onReset = () => queueMicrotask(() => setOwn(input.current?.value ?? ''));
    form.addEventListener('reset', onReset);
    return () => form.removeEventListener('reset', onReset);
  }, []);
  const current = value ?? own;
  const readId = useId();
  const read = readBackDate(current, type, clock);
  const describedBy = [rest['aria-describedby'], read ? readId : undefined].filter(Boolean).join(' ') || undefined;
  return (
    <span className={cn('flex flex-col gap-0.5', wrapperClassName)} data-date-field>
      <input
        {...rest}
        ref={input}
        type={type}
        className={className}
        aria-describedby={describedBy}
        {...(value === undefined ? { defaultValue } : { value })}
        onChange={(event) => {
          if (value === undefined) setOwn(event.target.value);
          onValueChange?.(event.target.value);
        }}
      />
      {/* Hidden from the label's name (a wrapping label would otherwise read it), and read as the field's description. */}
      <span id={readId} className="min-h-4 text-xs font-normal text-muted-foreground" aria-hidden="true" data-date-read>
        {read}
      </span>
    </span>
  );
}
