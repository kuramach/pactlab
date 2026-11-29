import { z } from 'zod';
import { formatAmount } from '@pactlab/domain';
import { EN_DOCUMENTS, type DocumentCopy, type DocumentLanguage } from '../document-copy/document-copy';

/**
 * The letter of intent's content (T-119): one maintained template whose blanks are named
 * fields, filled with values the pact records — agreed terms quoted verbatim, the parties —
 * and the fields the drafting side sets. No free-form drafting of legal prose, and nothing
 * buyer-confidential: it reads only the agreed terms, the parties and these fields.
 */
export const loiFieldsSchema = z.strictObject({
  exclusivityDays: z.number().int().min(1).max(365),
  /** Blank until the drafting side fills it; required before sending. */
  governingLaw: z.string().trim().max(200),
  expenses: z.string().trim().min(3).max(500),
  diligenceDays: z.number().int().min(1).max(365),
  targetSigningDate: z.iso.date().nullable(),
  responseDays: z.number().int().min(1).max(60),
  conditions: z.array(z.string().trim().min(3).max(300)).min(1).max(12),
});
export type LoiFields = z.infer<typeof loiFieldsSchema>;

export const DEFAULT_LOI_FIELDS: LoiFields = {
  exclusivityDays: 45,
  governingLaw: '',
  expenses: EN_DOCUMENTS.loi.defaultExpenses,
  diligenceDays: 30,
  targetSigningDate: null,
  responseDays: 10,
  conditions: [...EN_DOCUMENTS.loi.defaultConditions],
};

/** A new letter's fields, with the default wording in the pact's working language (T-174c). */
export function defaultLoiFields(copy: DocumentCopy = EN_DOCUMENTS): LoiFields {
  return { ...DEFAULT_LOI_FIELDS, expenses: copy.loi.defaultExpenses, conditions: [...copy.loi.defaultConditions] };
}

export interface LoiInput {
  readonly dealName: string;
  readonly buyerName: string;
  readonly sellerName: string;
  /** A trust holding the seller's interest (T-122): the letter names it, by its trustee, as the seller. */
  readonly sellerOfRecord?: { readonly name: string; readonly trusteeName: string } | null;
  readonly termsVersion: number;
  readonly agreedAt: string;
  readonly terms: readonly { readonly lever: string; readonly amount: string; readonly currency: string; readonly note: string; readonly dueOn?: string | null }[];
  readonly fields: LoiFields;
}

export interface LoiSection {
  readonly heading: string;
  readonly lines: readonly string[];
}

export interface LoiContent {
  /** The language it is written in (T-174c); absent on letters sent before, which are English. A sent letter keeps it. */
  readonly language?: DocumentLanguage;
  readonly title: string;
  readonly parties: string;
  readonly nonBinding: readonly LoiSection[];
  readonly binding: readonly LoiSection[];
  readonly signatureNote: string;
  readonly notice: string;
  /** Fields still blank: the letter cannot be sent until they are filled. */
  readonly unfilled: readonly string[];
}

export const LOI_NOTICE = EN_DOCUMENTS.loi.notice;

/** "1350000.00" → "USD 1,350,000.00", "JPY 150,000,000": the shared formatter, at the currency's minor unit (T-170), in the letter's locale. */
export function loiMoney(amount: string, currency: string, copy: DocumentCopy = EN_DOCUMENTS): string {
  return formatAmount(amount, currency, { fraction: 'minor', ...(copy.locale ? { locale: copy.locale } : {}) });
}

/** The letter in the given language; English by default. Only Pactlab's template is translated: agreed terms, notes and names are quoted as recorded. */
export function loiContent(input: LoiInput, copy: DocumentCopy = EN_DOCUMENTS): LoiContent {
  const { fields } = input;
  const l = copy.loi;
  const title = (lever: string) => copy.termTitles[lever] ?? lever;
  const agreedOn = copy.date(input.agreedAt);
  const price = input.terms.find((term) => term.lever === 'PURCHASE_PRICE');
  const others = input.terms.filter((term) => term.lever !== 'PURCHASE_PRICE');
  return {
    language: copy.language,
    title: l.title,
    parties: l.parties(input.buyerName, input.sellerOfRecord ? copy.sellerOfRecord.trust(input.sellerOfRecord.name, input.sellerOfRecord.trusteeName) : input.sellerName, input.dealName),
    nonBinding: [
      {
        heading: l.price,
        lines: price ? [l.priceLine(title(price.lever), loiMoney(price.amount, price.currency, copy), input.termsVersion, agreedOn)] : [l.priceAgreed(input.termsVersion, agreedOn)],
      },
      {
        heading: l.structure,
        lines: others.length > 0 ? others.map((term) => l.otherTerm(title(term.lever), loiMoney(term.amount, term.currency, copy), term.dueOn ? copy.date(term.dueOn) : null, term.note || null)) : [l.noOtherTerms],
      },
      { heading: l.diligence, lines: [l.diligenceLine(fields.diligenceDays)] },
      { heading: l.timeline, lines: [fields.targetSigningDate ? l.timelineBy(copy.date(fields.targetSigningDate)) : l.timelineOpen] },
      { heading: l.conditions, lines: fields.conditions },
      { heading: l.noObligation, lines: [l.noObligationLine] },
    ],
    binding: [
      { heading: l.exclusivity, lines: [l.exclusivityLine(fields.exclusivityDays)] },
      { heading: l.confidentiality, lines: [l.confidentialityLine] },
      { heading: l.governingLaw, lines: [l.governingLawLine(fields.governingLaw.trim() === '' ? l.toBeFilled : fields.governingLaw.trim())] },
      { heading: l.expenses, lines: [fields.expenses] },
      { heading: l.counterparts, lines: [l.counterpartsLine] },
      { heading: l.termination, lines: [l.terminationLine] },
    ],
    signatureNote: l.signatureNote,
    notice: l.notice,
    unfilled: fields.governingLaw.trim() === '' ? ['governingLaw'] : [],
  };
}
