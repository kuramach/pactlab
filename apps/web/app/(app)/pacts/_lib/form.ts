import { startPactSchema, type StartPactCommand } from '@pactlab/contracts';
import { lensesOffered, type CompanyType } from '@pactlab/domain';

export type PactFormResult = { ok: true; command: StartPactCommand } | { ok: false; field: string; message: string };

const PARTY_FIELDS = ['name', 'ownership', 'ticker', 'exchange', 'website', 'companyType'] as const;

const MESSAGES: Readonly<Record<string, string>> = {
  name: 'Give the Pact a name.',
  baseCurrency: 'Choose a currency.',
  'buyer.name': 'Name the buying entity.',
  'buyer.ownership': 'Say whether the buyer is public or private.',
  'buyer.ticker': 'A public buyer needs its ticker symbol.',
  'buyer.website': 'The buyer’s website must be a full http(s) address.',
  'seller.name': 'Name the selling entity.',
  'seller.ownership': 'Say whether the seller is public or private.',
  'seller.ticker': 'A public seller needs its ticker symbol.',
  'seller.website': 'The seller’s website must be a full http(s) address.',
  'seller.companyType': 'Choose what kind of company the seller is.',
  packModules: 'That module does not apply to this kind of company.',
  lenses: 'That lens does not apply to this kind of company.',
  'askingPrice.amount': 'Enter the asking price as a number, e.g. 25,000,000.',
  'askingPrice.currency': 'Choose the currency of the asking price.',
  'askingPrice.basis': 'Say whether the price is quoted as enterprise value or equity value.',
  'askingPrice.source': 'Say where the asking price came from.',
  'askingPrice.quotedOn': 'Use a valid date for when the price was quoted.',
  'askingPrice.earnOutAmount': 'The earn-out must be a number no larger than the asking price.',
};

const ASKING_FIELDS = ['amount', 'currency', 'basis', 'source', 'quotedOn', 'earnOutAmount', 'note'] as const;

/** The asking price, unless the user said it is not known yet. */
function asking(form: FormData) {
  if (form.get('askingPrice.known') === 'no') return null;
  const amount = form.get('askingPrice.amount');
  if (typeof amount !== 'string' || amount.trim() === '') return undefined;
  const fields = Object.fromEntries(ASKING_FIELDS.map((field) => [field, form.get(`askingPrice.${field}`) ?? '']));
  // The asking price is in the Pact's currency unless chosen otherwise.
  return { ...fields, currency: fields['currency'] || form.get('baseCurrency') || 'USD' };
}

function party(form: FormData, prefix: 'buyer' | 'seller') {
  const entries = PARTY_FIELDS.map((field) => [field, form.get(`${prefix}.${field}`)] as const).filter(
    ([, value]) => typeof value === 'string' && value !== '',
  );
  return Object.fromEntries(entries);
}

/** The lens choices the wizard showed (`lens.<id>` = on | off), or null when it showed none. */
function lensChoices(form: FormData) {
  const choices = [...form.keys()].filter((key) => key.startsWith('lens.')).map((key) => ({ id: key.slice('lens.'.length), enabled: form.get(key) === 'on' }));
  return choices.length > 0 ? choices : null;
}

/** Read the wizard's form into the shared contract; the API validates again. */
export function pactFromForm(form: FormData): PactFormResult {
  const parsed = startPactSchema.safeParse({
    name: form.get('name'),
    baseCurrency: form.get('baseCurrency') || undefined,
    initiatedBy: form.get('initiatedBy') === 'SELLER' ? 'SELLER' : 'BUYER',
    // A seller-led pact names no buyer: bidders are invited once it starts (T-097).
    buyer: form.get('initiatedBy') === 'SELLER' ? null : party(form, 'buyer'),
    seller: party(form, 'seller'),
    askingPrice: asking(form) ?? null,
    // The buyer's style (T-105); a seller-led pact has none.
    persona: form.get('initiatedBy') === 'SELLER' ? null : form.get('persona') || null,
    // Optional pack modules (T-199): the API keeps only those the seller's pack offers.
    packModules: String(form.get('packModules') ?? '').split(',').filter(Boolean),
    // The starting lens selection (T-218): one `lens.<id>` field per lens shown; none shown, the pact follows the defaults.
    lenses: lensChoices(form),
  });
  if (parsed.success) {
    if (form.get('askingPrice.known') !== 'no' && asking(form) === undefined)
      return { ok: false, field: 'askingPrice.amount', message: 'Enter the asking price, or choose “Not known yet”.' };
    return { ok: true, command: parsed.data };
  }
  const path = parsed.error.issues[0]?.path.join('.') ?? '';
  return { ok: false, field: path, message: MESSAGES[path] ?? 'Check the details and try again.' };
}

/** The steps this pact uses: a seller-led pact has no buying entity to describe (T-097). */
export function stepsFor(values: Readonly<Record<string, string>>): readonly WizardStep[] {
  // The lens step (T-218) only for a company type with lenses to choose.
  const lenses = lensesOffered((values['seller.companyType'] ?? null) as CompanyType | null).length > 0;
  return WIZARD_STEPS.filter((step) => (step !== 'buyer' || values['initiatedBy'] !== 'SELLER') && (step !== 'lenses' || lenses));
}

/** Wizard steps in order; each owns the fields with its prefix. */
export const WIZARD_STEPS = ['pact', 'buyer', 'seller', 'lenses', 'asking', 'review'] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

export function stepOfField(field: string): WizardStep {
  if (field.startsWith('buyer')) return 'buyer';
  if (field.startsWith('seller')) return 'seller';
  if (field.startsWith('askingPrice')) return 'asking';
  if (field.startsWith('lens')) return 'lenses';
  return 'pact';
}

/** The first problem at or before this step, so Next only blocks on what the user has seen. */
export function problemUpTo(step: WizardStep, values: Readonly<Record<string, string>>): string | null {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  const result = pactFromForm(data);
  if (result.ok) return null;
  return WIZARD_STEPS.indexOf(stepOfField(result.field)) <= WIZARD_STEPS.indexOf(step) ? result.message : null;
}
