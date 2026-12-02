import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DateField, readBackDate } from './index';

const EN = { dateLocale: 'en-GB', timeZone: 'UTC' };
const DE = { dateLocale: 'de-DE', timeZone: 'Europe/Berlin' };
const JA = { dateLocale: 'ja-JP', timeZone: 'Asia/Tokyo' };

describe('DateField (T-213e2, C-5)', () => {
  it('reads a typed day back in the reader’s language, never moved by a zone', () => {
    expect(readBackDate('2026-12-01', 'date', EN)).toBe('1 Dec 2026');
    expect(readBackDate('2026-12-01', 'date', DE)).toBe('01.12.2026');
    expect(readBackDate('2026-12-01', 'date', JA)).toBe('2026/12/01');
    expect(readBackDate('', 'date', EN)).toBe('');
    expect(readBackDate('12/01/2026', 'date', EN)).toBe('');
  });

  it('reads a typed time back in the reader’s zone, the zone named', () => {
    expect(readBackDate('2026-12-01T14:30', 'datetime-local', DE)).toMatch(/^01\.12\.2026, 14:30 MEZ$/);
    expect(readBackDate('2026-12-01T14:30', 'datetime-local', EN)).toBe('1 Dec 2026, 14:30 UTC');
    expect(readBackDate('2026-12-01', 'datetime-local', EN)).toBe('');
  });

  it('keeps the native field and submits what it always did', () => {
    const html = renderToStaticMarkup(<DateField name="dueOn" clock={DE} defaultValue="2026-12-01" required className="box" aria-label="Due" />);
    expect(html).toContain('type="date"');
    expect(html).toContain('name="dueOn"');
    expect(html).toContain('value="2026-12-01"');
    expect(html).toContain('required');
    expect(html).toContain('01.12.2026');
    expect(html).toMatch(/aria-describedby="[^"]+"/);
    const empty = renderToStaticMarkup(<DateField name="d" clock={EN} />);
    expect(empty).not.toContain('aria-describedby');
    expect(renderToStaticMarkup(<DateField name="t" type="datetime-local" clock={EN} defaultValue="2026-12-01T09:05" />)).toContain('1 Dec 2026, 09:05 UTC');
  });
});
