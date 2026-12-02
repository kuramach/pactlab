/**
 * Message catalogs (T-172, ADR 0064): the same conventions as the site (T-171, ADR 0057). English is the source;
 * a translation is an overlay of the same shape with only the words, checked by the compiler (`Localized<T>`) and,
 * when built, by `localize`, which throws on any missing or empty string, so no screen ever falls back to English
 * key by key. Placeholders are `{name}`; plurals are a forms object chosen by `Intl.PluralRules`.
 */

/** The translatable shape of a source catalog: every string, at the same place. */
export type Localized<T> = T extends string
  ? string
  : T extends readonly (infer U)[]
    ? readonly Localized<U>[]
    : T extends object
      ? { readonly [K in keyof T]: Localized<T[K]> }
      : never;

/** A translation that does not fit its source. Raised at build or first use; never swallowed. */
export class CatalogError extends Error {}

/** The English source with every word replaced by the translation's. */
export function localize<T>(source: T, overlay: Localized<T>, path = '$'): T {
  if (typeof source === 'string') {
    if (typeof overlay !== 'string' || overlay.trim() === '') throw new CatalogError(`Missing translation at ${path}`);
    return overlay as T;
  }
  if (Array.isArray(source)) {
    const items = overlay as unknown as readonly unknown[];
    if (!Array.isArray(items) || items.length !== source.length) throw new CatalogError(`Expected ${source.length} entries at ${path}`);
    return source.map((entry: unknown, index) => localize(entry, items[index] as Localized<unknown>, `${path}[${index}]`)) as T;
  }
  if (source && typeof source === 'object') {
    const translated = (overlay ?? {}) as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(source)) result[key] = localize(value, translated[key] as Localized<unknown>, `${path}.${key}`);
    for (const key of Object.keys(translated)) if (!(key in result)) throw new CatalogError(`Unexpected key at ${path}.${key}`);
    return result as T;
  }
  return source;
}

/** Every string's path, for completeness tests. */
export function stringPaths(value: unknown, path = '$'): string[] {
  if (typeof value === 'string') return [path];
  if (Array.isArray(value)) return value.flatMap((entry, index) => stringPaths(entry, `${path}[${index}]`));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, entry]) => stringPaths(entry, `${path}.${key}`));
  return [];
}

/** The `{name}` placeholders in a message, for checking that a translation keeps them. */
export function placeholders(message: string): string[] {
  return [...message.matchAll(/\{(\w+)\}/g)].map((match) => match[1] as string).sort();
}

/** `fill('{count} findings', { count: '3' })`. A placeholder with no value is left visible, never dropped. */
export function fill(message: string, values: Readonly<Record<string, string | number>>): string {
  return message.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}

/**
 * A message in plural forms. `one` and `other` are always required (English needs both); a language with more
 * forms adds them, and a language with fewer still fills both. `{count}` is the formatted count.
 */
export interface PluralForms {
  readonly zero?: string;
  readonly one: string;
  readonly two?: string;
  readonly few?: string;
  readonly many?: string;
  readonly other: string;
}

const PLURAL_RULES = new Map<string, Intl.PluralRules>();

/** The form for `count` in `locale`, with `{count}` and any other values filled in. */
export function plural(locale: string, count: number, forms: PluralForms, values: Readonly<Record<string, string | number>> = {}, formatted = String(count)): string {
  let rules = PLURAL_RULES.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    PLURAL_RULES.set(locale, rules);
  }
  const form = rules.select(count) as keyof PluralForms;
  return fill(forms[form] ?? forms.other, { count: formatted, ...values });
}

/**
 * The reader's time zone (T-213e, review item 19). Stored timestamps are UTC; a person reads them in their own zone,
 * which the browser reports and the app keeps in a cookie. Kept here, beside the other locale helpers, so screens
 * never call Intl themselves.
 */
export const DEFAULT_TIME_ZONE = 'UTC';

/** The zone the browser runs in (`Europe/Berlin`), or UTC when it reports none. Client only. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIME_ZONE;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

/** A known IANA zone name as given, else UTC: a cookie is untrusted input. */
export function validTimeZone(value: unknown): string {
  if (typeof value !== 'string' || value === '' || value.length > 64) return DEFAULT_TIME_ZONE;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value;
  } catch {
    return DEFAULT_TIME_ZONE;
  }
}

/** The zone's short name at that moment, in the reader's language (`CET`, `GMT+1`, `UTC`). */
export function zoneLabel(at: Date, timeZone: string, lang: string): string {
  try {
    const part = new Intl.DateTimeFormat(lang, { timeZone, timeZoneName: 'short' }).formatToParts(at).find((entry) => entry.type === 'timeZoneName');
    return part?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}

/** How far `timeZone` is ahead of UTC at `at`, in minutes. */
function offsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((entry) => entry.type === type)?.value ?? 0);
  const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((local - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * A wall-clock time typed in the reader's zone (`2026-12-01T14:30`, as a `datetime-local` field gives it) as a UTC
 * instant, or null when it is not one.
 */
export function zonedLocalToUtc(local: string, timeZone: string): Date | null {
  const match = LOCAL.exec(local);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number) as [number, number, number, number, number, number];
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  if (Number.isNaN(guess)) return null;
  // Two passes settle the offset across a daylight-saving change.
  let instant = guess - offsetMinutes(new Date(guess), timeZone) * 60_000;
  instant = guess - offsetMinutes(new Date(instant), timeZone) * 60_000;
  return new Date(instant);
}

/** A UTC instant as the wall-clock `YYYY-MM-DDTHH:mm` a `datetime-local` field shows in the reader's zone. */
export function utcToZonedLocal(value: string | Date, timeZone: string): string {
  const at = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(at.getTime())) return '';
  return new Date(at.getTime() + offsetMinutes(at, timeZone) * 60_000).toISOString().slice(0, 16);
}
