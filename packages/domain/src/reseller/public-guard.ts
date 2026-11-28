import type { ProgramTerms } from './terms';

/**
 * The public-surface guard (T-093 guardrail): the program's figures never appear on the site, in
 * llms.txt or in prospect emails. These patterns come from the terms themselves, so changing a rate
 * changes what the guard looks for.
 */
export function programFigurePatterns(terms: ProgramTerms): RegExp[] {
  const figures = new Set<string>([...terms.ratesByCustomerYear, terms.customerDiscount.percent].map((figure) => figure.replace(/\.0+$/, '')));
  const patterns: RegExp[] = [];
  for (const figure of figures) {
    const n = figure.replace('.', '[.,]');
    // "15%", "15 %", "15 percent", "15 Prozent", "15 pour cent", "15％" — the figure as a rate, in any launch language.
    patterns.push(new RegExp(`(?<![\\d.,])${n}\\s?(?:%|％|percent\\b|per cent\\b|prozent\\b|pour\\s?cent\\b|パーセント)`, 'i'));
  }
  patterns.push(/\bcommission (?:rate|of)\b/i, /\b(?:first|1st)[- ]year discount\b/i);
  return patterns;
}

/** The figures a text gives away, quoted, or none. */
export function leakedProgramFigures(text: string, terms: ProgramTerms): string[] {
  return programFigurePatterns(terms).flatMap((pattern) => {
    const found = pattern.exec(text);
    return found ? [found[0]] : [];
  });
}
