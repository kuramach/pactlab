import { formatDate, formatDateTime } from '@pactlab/domain';
import { zoneLabel } from '@pactlab/ui';

/**
 * Dates in the reader's language and time zone (T-213e, review item 19). Kept apart from the catalogs so a client
 * component can format a date with the `dateLocale` and `timeZone` its server parent passes down, without loading
 * every language.
 */
export interface ReaderClock {
  readonly dateLocale: string;
  readonly timeZone: string;
}

/** A calendar date with no time: the same day everywhere, never moved by a time zone. */
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `1 Dec 2026` in English, `1. Dez. 2026` in German. A moment is the day it was in the reader's zone. */
export function readerDate(value: string | Date, clock: ReaderClock): string {
  return formatDate(value, { locale: clock.dateLocale, timeZone: typeof value === 'string' && CALENDAR_DATE.test(value) ? 'UTC' : clock.timeZone });
}

/** `1 Dec 2026, 14:30 CET`: the moment in the reader's zone, with the zone named. */
export function readerDateTime(value: string | Date, clock: ReaderClock): string {
  const text = formatDateTime(value, { locale: clock.dateLocale, timeZone: clock.timeZone });
  const at = value instanceof Date ? value : new Date(value);
  return Number.isNaN(at.getTime()) ? text : `${text} ${zoneLabel(at, clock.timeZone, clock.dateLocale)}`;
}

/** English in UTC: the clock for shared pieces whose callers have not passed the reader's. */
export const UTC_CLOCK: ReaderClock = { dateLocale: 'en-GB', timeZone: 'UTC' };
