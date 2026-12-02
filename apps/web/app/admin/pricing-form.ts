import { priceBookDraftBodySchema, type PriceBookDraftBody } from '@pactlab/contracts';
import { isPricingMarket, marketCurrency, PRICE_PLANS } from '@pactlab/domain';
import { DEFAULT_TIME_ZONE, zonedLocalToUtc } from '@pactlab/ui';
import { EN, type I18n } from '../../lib/i18n';

/** The most bands a book holds (the contract's limit). */
export const MAX_BANDS = 10;

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim().replaceAll(',', '');
const count = (form: FormData, name: string) => {
  const value = text(form, name);
  return /^\d{1,7}$/.test(value) ? Number(value) : Number.NaN;
};

/**
 * The draft book from the console's form (T-177b). A band row with no basis points is left out, which is how
 * a band is removed; an empty "up to" makes a band open-ended. Amounts stay decimal strings; the contract
 * runs the domain's checks and names the first field that is wrong.
 */
export function draftFromForm(form: FormData, market: string): { ok: true; book: PriceBookDraftBody } | { ok: false; field: string } {
  const bands = [];
  for (let index = 0; index < MAX_BANDS; index += 1) {
    if (text(form, `band-${index}-bps`) === '') continue;
    const upTo = text(form, `band-${index}-upTo`);
    bands.push({
      upTo: upTo === '' ? null : upTo,
      bps: text(form, `band-${index}-bps`),
      includes: { documents: count(form, `band-${index}-documents`), aiBudget: text(form, `band-${index}-aiBudget`) },
    });
  }
  // Team and Firm (T-215): a plan with no fixed-fee discount is left out, which is how a plan is removed.
  const plans = PRICE_PLANS.flatMap((plan) =>
    text(form, `plan-${plan}-fixedDiscountPct`) === ''
      ? []
      : [{
          plan,
          fixedDiscountPct: text(form, `plan-${plan}-fixedDiscountPct`),
          variableDiscountPct: text(form, `plan-${plan}-variableDiscountPct`),
          includedPacts: count(form, `plan-${plan}-includedPacts`),
          prepaidAmount: text(form, `plan-${plan}-prepaidAmount`),
        }],
  );
  const parsed = priceBookDraftBodySchema.safeParse({
    // The market is the book's key; its currency follows it (T-195).
    market,
    currency: isPricingMarket(market) ? marketCurrency(market) : '',
    fixedFee: text(form, 'fixedFee'),
    baseIncludes: { documents: count(form, 'baseDocuments'), aiBudget: text(form, 'baseAiBudget') },
    bands,
    variableCap: text(form, 'variableCap'),
    pilotFlat: text(form, 'pilotFlat'),
    rounding: text(form, 'rounding'),
    plans,
  });
  if (parsed.success) return { ok: true, book: parsed.data };
  // A plan's problem is named by the plan, not its place in the list.
  const field = parsed.error.issues[0]?.path.join('.') || 'book';
  return { ok: false, field: field.replace(/^plans\.(\d+)/, (whole, index: string) => (plans[Number(index)] ? `plans.${plans[Number(index)]?.plan}` : whole)) };
}

/** A book field's name for people: `bands.1.bps` → "Band 2 basis points". */
export function fieldLabel(field: string, t: I18n = EN): string {
  const words = t.m.consolePricing.fields;
  const named: Record<string, string> = {
    fixedFee: words.fixedFee,
    variableCap: words.variableCap,
    pilotFlat: words.pilotFlat,
    rounding: words.rounding,
    'baseIncludes.documents': words.baseDocuments,
    'baseIncludes.aiBudget': words.baseAiBudget,
    bands: words.bands,
    book: words.book,
  };
  if (named[field]) return named[field];
  // A plan's field, by the plan's name (`plans.TEAM.prepaidAmount`).
  const plan = /^plans(?:\.(TEAM|FIRM))?(?:\.(.+))?$/.exec(field);
  if (plan) {
    if (!plan[1]) return words.plans;
    const id = plan[1];
    const name = (t.m.consolePricing.figures.planNames as Record<string, string>)[id] ?? id;
    const parts: Record<string, string> = { fixedDiscountPct: words.planFixed, variableDiscountPct: words.planVariable, includedPacts: words.planPacts, prepaidAmount: words.planPrepaid };
    return t.fill(plan[2] ? (parts[plan[2]] ?? words.plan) : words.plan, { plan: name });
  }
  const band = /^bands\.(\d+)(?:\.(.+))?$/.exec(field);
  if (!band) return field;
  const parts: Record<string, string> = { upTo: words.bandUpTo, bps: words.bandBps, 'includes.documents': words.bandDocuments, 'includes.aiBudget': words.bandAiBudget };
  return t.fill(band[2] ? (parts[band[2]] ?? words.band) : words.band, { n: Number(band[1]) + 1 });
}

/**
 * A datetime-local value, typed in the operator's own zone (T-213e2, as the console now shows times), to an ISO
 * instant; blank is now (null).
 */
export function effectiveFromInput(value: string, timeZone = DEFAULT_TIME_ZONE): { ok: true; at: string | null } | { ok: false } {
  const trimmed = value.trim();
  if (trimmed === '') return { ok: true, at: null };
  const at = zonedLocalToUtc(trimmed, timeZone);
  return at && !Number.isNaN(at.getTime()) ? { ok: true, at: at.toISOString() } : { ok: false };
}
