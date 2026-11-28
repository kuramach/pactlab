import type { PriceBookChange } from '@pactlab/contracts';
import type { PriceBook } from '@pactlab/domain';

type Book = Pick<PriceBook, 'fixedFee' | 'baseIncludes' | 'bands' | 'variableCap' | 'pilotFlat' | 'rounding'>;

/** Every field that differs between two versions of one market's book, in the book's order; amounts as stored. */
export function bookChanges(before: Book, after: Book): PriceBookChange[] {
  const changes: PriceBookChange[] = [];
  const text = (value: string | number | null) => (value === null ? null : String(value));
  const compare = (field: string, from: string | number | null, to: string | number | null) => {
    if (text(from) !== text(to)) changes.push({ field, from: text(from), to: text(to) });
  };
  compare('fixedFee', before.fixedFee, after.fixedFee);
  compare('baseIncludes.documents', before.baseIncludes.documents, after.baseIncludes.documents);
  compare('baseIncludes.aiBudget', before.baseIncludes.aiBudget, after.baseIncludes.aiBudget);
  for (let index = 0; index < Math.max(before.bands.length, after.bands.length); index += 1) {
    const from = before.bands[index];
    const to = after.bands[index];
    if (!from || !to) {
      // A band added or removed: one line for the band, not one per field.
      compare(`bands.${index}`, from ? `${from.bps} bps up to ${from.upTo ?? 'no limit'}` : null, to ? `${to.bps} bps up to ${to.upTo ?? 'no limit'}` : null);
      continue;
    }
    compare(`bands.${index}.upTo`, from.upTo, to.upTo);
    compare(`bands.${index}.bps`, from.bps, to.bps);
    compare(`bands.${index}.includes.documents`, from.includes.documents, to.includes.documents);
    compare(`bands.${index}.includes.aiBudget`, from.includes.aiBudget, to.includes.aiBudget);
  }
  compare('variableCap', before.variableCap, after.variableCap);
  compare('pilotFlat', before.pilotFlat, after.pilotFlat);
  compare('rounding', before.rounding, after.rounding);
  return changes;
}
