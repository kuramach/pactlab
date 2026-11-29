import type { PackSection, SellerSupport } from './registry';

/** Where a figure in the guidance or the pack comes from: a document page, imported rows, a metric, a finding or a claim. */
export interface SellerSource {
  readonly kind: 'DOCUMENT_PAGE' | 'IMPORT_ROWS' | 'METRIC' | 'FINDING' | 'CLAIM';
  readonly label: string;
  readonly documentId: string | null;
  readonly pageNumber: number | null;
  readonly evidenceItemIds: readonly string[];
}

/**
 * One line of the justification pack. `anchor` is what the citation vouches for (a figure as written,
 * or a finding's own words); an edit that drops it drops the citation, visibly.
 */
export interface PackItem {
  readonly key: string;
  readonly section: PackSection;
  readonly text: string;
  readonly anchor: string | null;
  readonly support: SellerSupport;
  readonly sources: readonly SellerSource[];
  /** The seller edited the text so it no longer states what the citation vouched for. */
  readonly citationRemoved: boolean;
  readonly edited: boolean;
}

const collapse = (value: string) => value.toLowerCase().replace(/\s+/g, ' ').trim();
/** Numbers as written, thousands separators dropped: "1,234,500.00" and "1234500.00" read the same. */
const numbers = (value: string) => [...value.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((match) => match[0].replace(/,/g, ''));

/** Whether a text still states what its citation vouches for: the anchor's words, or its figure. */
export function anchorPresent(text: string, anchor: string): boolean {
  if (collapse(text).includes(collapse(anchor))) return true;
  const figures = numbers(anchor).filter((figure) => figure.replace(/\D/g, '').length >= 3);
  if (figures.length === 0) return false;
  const stated = new Set(numbers(text));
  return figures.every((figure) => stated.has(figure));
}

/**
 * The seller edits an item's words. The citation survives when the text still states what it
 * vouched for; otherwise the item becomes a claim, marked as having lost its citation. A claim
 * stays a claim whatever it says: an edit never turns an assertion into evidence.
 */
export function editPackItem(item: PackItem, text: string): PackItem {
  const next = text.replace(/\s+/g, ' ').trim();
  if (next === item.text) return item;
  if (item.support === 'CLAIM') return { ...item, text: next, edited: true };
  if (item.anchor !== null && anchorPresent(next, item.anchor)) return { ...item, text: next, edited: true };
  return { ...item, text: next, edited: true, support: 'CLAIM', sources: [], citationRemoved: true };
}

/** A line the seller adds: their own words, so always a claim. */
export function sellerPackItem(key: string, section: PackSection, text: string): PackItem {
  return { key, section, text: text.replace(/\s+/g, ' ').trim(), anchor: null, support: 'CLAIM', sources: [], citationRemoved: false, edited: true };
}
