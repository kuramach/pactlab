'use client';

import {
  COMPANY_TYPE_LABELS,
  deriveTransactionType,
  isReleasedCompanyType,
  lensesOffered,
  lensHelp,
  modulesOffered,
  PACK_LENSES,
  sourcesFor,
  TRANSACTION_TYPE_EXPLANATIONS,
  type CompanyType,
  type LensRegistry,
} from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, DateField, Glossed, type DateFieldClock } from '@pactlab/ui';
import { useActionState, useState } from 'react';
import type { Messages } from '../../../../lib/i18n';
import { problemUpTo, stepsFor, type WizardStep } from '../_lib/form';
import { startPact, type StartPactState } from './actions';
import { PersonaCard } from '../../valuation/_lib/persona-card';
import { LensHelp, type LensWords } from '../../deals/_lib/lens-help';
import type { PersonaOption } from '../../valuation/_lib/pricing';

export type WizardCopy = Messages['pactWizard'];

/** A link's scheme as a field's placeholder: a format, not copy. */
const URL_PREFIX = 'https://';

/** The buyer's deal-making style (T-105): the options and the organization default it starts on. */
export interface PersonaChoice {
  readonly defaultPersona: string;
  readonly options: readonly PersonaOption[];
}

/** How this buyer prices what diligence finds. Buyer-confidential; changeable any time on the pact. */
function PersonaField({ values, set, personas, copy }: { values: Values; set: (key: string, value: string) => void; personas: PersonaChoice; copy: WizardCopy }) {
  return (
    <fieldset className="flex flex-col gap-2 text-sm">
      <legend className="mb-1 font-medium">{copy.persona.title}</legend>
      <p className="text-xs text-muted-foreground">{copy.persona.description}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {personas.options.map((option) => (
          <label key={option.persona} className="cursor-pointer">
            <PersonaCard
              option={option}
              selected={values['persona'] === option.persona}
              control={<input type="radio" name="persona-choice" checked={values['persona'] === option.persona} onChange={() => set('persona', option.persona)} className="mt-1 h-4 w-4 accent-foreground" aria-label={option.label} />}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The organization's lens defaults (T-218), by `${companyType}:${lensId}`; a lens with none uses the registry's. */
export type LensDefaults = Readonly<Record<string, boolean>>;

const lensDefault = (type: string, id: string, fallback: boolean, defaults: LensDefaults) => defaults[`${type}:${id}`] ?? fallback;

/** Every lens the seller's company type offers, at the organization's default: what a pact starts with if nobody chooses. */
export function defaultLensValues(type: string | undefined, defaults: LensDefaults, registry: LensRegistry = PACK_LENSES): Values {
  return Object.fromEntries(lensesOffered((type ?? null) as CompanyType | null, registry).map((lens) => [`lens.${lens.id}`, lensDefault(lens.companyType, lens.id, lens.defaultOn, defaults) ? 'on' : 'off']));
}

/**
 * Pact creation's lens step (T-218): each lens the seller's company type offers, with the registry's help so a
 * first-time user can tell whether it fits the deal, pre-selected at the organization's default, and a clear way to
 * keep the defaults. The starting selection is recorded with the pact; it can change later on Sources.
 */
export function LensFields({ values, set, defaults, words, registry = PACK_LENSES }: { values: Values; set: (key: string, value: string) => void; defaults: LensDefaults; words: LensWords; registry?: LensRegistry }) {
  const type = values['seller.companyType'];
  const offered = lensesOffered((type ?? null) as CompanyType | null, registry);
  const resetDefaults = () => {
    for (const [key, value] of Object.entries(defaultLensValues(type, defaults, registry))) set(key, value);
  };
  return (
    <div className="flex flex-col gap-4 text-sm">
      <p className="text-muted-foreground">{words.wizard.intro}</p>
      <div>
        <Button type="button" variant="outline" size="sm" onClick={resetDefaults}>
          {words.wizard.keepDefaults}
        </Button>
      </div>
      {offered.map((lens) => {
        const on = values[`lens.${lens.id}`] === 'on';
        const fallback = lensDefault(lens.companyType, lens.id, lens.defaultOn, defaults);
        return (
          <label key={lens.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${on ? 'border-indigo-ink bg-muted' : 'border-border'}`}>
            <input type="checkbox" className="mt-1 h-4 w-4 accent-foreground" checked={on} onChange={(event) => set(`lens.${lens.id}`, event.target.checked ? 'on' : 'off')} />
            <span className="flex flex-col gap-2">
              <span className="flex flex-wrap items-center gap-2 font-medium">
                {lens.title}
                <Badge variant="neutral">{words.wizard.defaultIs.replace('{state}', fallback ? words.on : words.off)}</Badge>
              </span>
              <LensHelp lens={lensHelp(lens)} words={words} />
            </span>
          </label>
        );
      })}
    </div>
  );
}

const ASKING_SOURCES = ['TEASER', 'MANAGEMENT', 'LETTER_OF_INTENT', 'BANKER', 'OTHER'] as const;

const groupDigits = (value: string) => {
  const [integer = '', fraction] = value.replaceAll(',', '').split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
};

/** The seller's number, as quoted. This is what the platform tests. */
function AskingFields({ values, set, copy, clock }: { values: Values; set: (key: string, value: string) => void; copy: WizardCopy; clock: DateFieldClock }) {
  const known = values['askingPrice.known'] !== 'no';
  const field = (name: string) => values[`askingPrice.${name}`] ?? '';
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-2 sm:grid-cols-2">
        {[
          ['yes', copy.asking.known, copy.asking.knownDetail],
          ['no', copy.asking.unknown, copy.asking.unknownDetail],
        ].map(([value, label, detail]) => (
          <label
            key={value}
            className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-3 text-sm ${
              (value === 'no') !== known ? 'border-indigo-ink bg-muted' : 'border-border'
            }`}
          >
            <span className="flex items-center gap-2 font-medium">
              <input type="radio" checked={(value === 'no') !== known} onChange={() => set('askingPrice.known', value ?? 'yes')} />
              {label}
            </span>
            <span className="text-muted-foreground">{detail}</span>
          </label>
        ))}
      </div>
      {known ? (
        <>
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <Field label={copy.asking.price}>
              <input
                className={inputClass}
                inputMode="decimal"
                placeholder="25,000,000"
                value={field('amount')}
                onChange={(event) => set('askingPrice.amount', groupDigits(event.target.value.replace(/[^\d.,]/g, '')))}
                autoFocus
              />
            </Field>
            <Field label={copy.currency}>
              <select className={inputClass} value={field('currency') || values['baseCurrency']} onChange={(event) => set('askingPrice.currency', event.target.value)}>
                {CURRENCIES.map((currency) => (
                  <option key={currency}>{currency}</option>
                ))}
              </select>
            </Field>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{copy.asking.quotedAs}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(
                [
                  ['ENTERPRISE_VALUE', copy.asking.enterpriseValue, copy.asking.enterpriseValueDetail],
                  ['EQUITY_VALUE', copy.asking.equityValue, copy.asking.equityValueDetail],
                ] as const
              ).map(([value, label, detail]) => (
                <label
                  key={value}
                  className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-3 text-sm ${field('basis') === value ? 'border-indigo-ink bg-muted' : 'border-border'}`}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <input type="radio" checked={field('basis') === value} onChange={() => set('askingPrice.basis', value)} />
                    {label}
                  </span>
                  <span className="text-muted-foreground">{detail}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={copy.asking.cameFrom}>
              <select className={inputClass} value={field('source')} onChange={(event) => set('askingPrice.source', event.target.value)}>
                {ASKING_SOURCES.map((value) => (
                  <option key={value} value={value}>
                    {copy.asking.sources[value]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={copy.asking.dateQuoted} hint={copy.optional}>
              <DateField className={inputClass} value={field('quotedOn')} onValueChange={(value) => set('askingPrice.quotedOn', value)} clock={clock} />
            </Field>
            <Field label={copy.asking.earnOut} hint={copy.asking.earnOutHint}>
              <input
                className={inputClass}
                inputMode="decimal"
                value={field('earnOutAmount')}
                onChange={(event) => set('askingPrice.earnOutAmount', groupDigits(event.target.value.replace(/[^\d.,]/g, '')))}
              />
            </Field>
            <Field label={copy.asking.note} hint={copy.asking.noteHint}>
              <input className={inputClass} maxLength={500} value={field('note')} onChange={(event) => set('askingPrice.note', event.target.value)} />
            </Field>
          </div>
        </>
      ) : null}
    </div>
  );
}

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR', 'JPY', 'CHF', 'SGD'] as const;

const inputClass =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';

type Values = Record<string, string>;

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      {children}
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function PartyFields({
  role,
  values,
  set,
  companyTypes,
  copy,
}: {
  role: 'buyer' | 'seller';
  values: Values;
  set: (key: string, value: string) => void;
  /** Released packs only, or every type in preview (dev, qa), where unreleased ones are marked. */
  companyTypes: readonly CompanyType[];
  copy: WizardCopy;
}) {
  const key = (field: string) => `${role}.${field}`;
  const ownership = values[key('ownership')] ?? '';
  return (
    <div className="flex flex-col gap-4">
      <Field label={copy.party.name}>
        <input
          className={inputClass}
          value={values[key('name')] ?? ''}
          onChange={(event) => set(key('name'), event.target.value)}
          maxLength={200}
          autoFocus
        />
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{copy.party.publicOrPrivate}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(['PRIVATE', 'PUBLIC'] as const).map((option) => (
            <label
              key={option}
              className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-3 text-sm ${
                ownership === option ? 'border-indigo-ink bg-muted' : 'border-border'
              }`}
            >
              <span className="flex items-center gap-2 font-medium">
                <input
                  type="radio"
                  name={`${role}-ownership`}
                  checked={ownership === option}
                  onChange={() => set(key('ownership'), option)}
                />
                {option === 'PUBLIC' ? copy.party.public : copy.party.private}
              </span>
              <span className="text-muted-foreground">
                {option === 'PUBLIC' ? copy.party.publicDetail : copy.party.privateDetail}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {ownership === 'PUBLIC' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={copy.party.ticker}>
            <input
              className={`${inputClass} uppercase`}
              value={values[key('ticker')] ?? ''}
              onChange={(event) => set(key('ticker'), event.target.value)}
              maxLength={12}
            />
          </Field>
          <Field label={copy.party.exchange} hint={copy.party.exchangeHint}>
            <input
              className={inputClass}
              value={values[key('exchange')] ?? ''}
              onChange={(event) => set(key('exchange'), event.target.value)}
              maxLength={40}
            />
          </Field>
        </div>
      ) : null}
      <Field label={copy.party.website} hint={copy.optional}>
        <input
          className={inputClass}
          type="url"
          placeholder={URL_PREFIX}
          value={values[key('website')] ?? ''}
          onChange={(event) => set(key('website'), event.target.value)}
        />
      </Field>
      {role === 'seller' ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{copy.party.kind}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {companyTypes.map((type) => {
              const plan = sourcesFor(type);
              const selected = values[key('companyType')] === type;
              return (
                <label
                  key={type}
                  className={`flex cursor-pointer items-start justify-between gap-2 rounded-lg border p-3 text-sm ${
                    selected ? 'border-indigo-ink bg-muted' : 'border-border'
                  }`}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <input
                      type="radio"
                      name="seller-company-type"
                      checked={selected}
                      onChange={() => {
                        set(key('companyType'), type);
                        // A module belongs to its pack (T-199): another company type starts without it.
                        set('packModules', '');
                      }}
                    />
                    {COMPANY_TYPE_LABELS[type]}
                    {isReleasedCompanyType(type) ? null : <Badge variant="draft">{copy.party.preview}</Badge>}
                  </span>
                  {/* Only the exception is badged (T-213b item 18): a full pack is the norm, so it says nothing. */}
                  {type === 'OTHER' || plan.packAvailable ? null : <Badge>{copy.party.packPlanned}</Badge>}
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}
      {role === 'seller' && modulesOffered(values[key('companyType')] as CompanyType | undefined).length > 0 ? (
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="mb-1 font-medium">{copy.party.modules}</legend>
          {/* The modules the seller's pack offers (T-199, T-210b): each stored on the pact by its own id, changeable later on Sources. */}
          {modulesOffered(values[key('companyType')] as CompanyType | undefined).map((module) => {
            const chosen = (values['packModules'] ?? '').split(',').filter(Boolean);
            return (
              <label key={module.id} className="flex cursor-pointer items-start gap-2 rounded-lg border border-border p-3">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-foreground"
                  checked={chosen.includes(module.id)}
                  onChange={(event) => set('packModules', (event.target.checked ? [...chosen, module.id] : chosen.filter((id) => id !== module.id)).join(','))}
                />
                <span className="flex flex-col gap-1">
                  <span className="font-medium">{copy.party.moduleOptions[module.id].label}</span>
                  <span className="text-muted-foreground">{copy.party.moduleOptions[module.id].detail}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
      ) : null}
    </div>
  );
}

function Review({ values, copy, lensWords }: { values: Values; copy: WizardCopy; lensWords: LensWords }) {
  const lenses = lensesOffered((values['seller.companyType'] ?? null) as CompanyType | null);
  const onLenses = lenses.filter((lens) => values[`lens.${lens.id}`] === 'on');
  const buyer = { name: values['buyer.name'] ?? '', ownership: values['buyer.ownership'] === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE' } as const;
  const seller = { name: values['seller.name'] ?? '', ownership: values['seller.ownership'] === 'PUBLIC' ? 'PUBLIC' : 'PRIVATE' } as const;
  const dealType = deriveTransactionType(buyer, seller);
  const plan = sourcesFor((values['seller.companyType'] ?? 'OTHER') as CompanyType, (values['packModules'] ?? '').split(',').filter(Boolean));
  const describe = (party: typeof buyer, prefix: string) => {
    const ticker = values[`${prefix}.ticker`]?.trim().toUpperCase();
    return `${party.name} · ${party.ownership === 'PUBLIC' ? `${copy.review.public}${ticker ? ` (${ticker})` : ''}` : copy.review.private}`;
  };
  return (
    <div className="flex flex-col gap-5 text-sm">
      <dl className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-border p-3">
          <dt className="text-xs uppercase tracking-wide text-muted-foreground">{copy.review.buyer}</dt>
          <dd className="font-medium">{values['initiatedBy'] === 'SELLER' ? copy.review.bidProcess : describe(buyer, 'buyer')}</dd>
        </div>
        <div className="rounded-lg border border-border p-3">
          <dt className="text-xs uppercase tracking-wide text-muted-foreground">{copy.review.seller}</dt>
          <dd className="font-medium">{describe(seller, 'seller')}</dd>
        </div>
      </dl>
      <div className="flex flex-col gap-1 rounded-lg border border-border p-4">
        <span className="text-xs uppercase tracking-wide text-muted-foreground">{copy.asking.price}</span>
        {values['askingPrice.known'] === 'no' ? (
          <span className="text-muted-foreground">{copy.review.priceUnknown}</span>
        ) : (
          <span className="text-base font-semibold">
            {values['askingPrice.currency'] || values['baseCurrency']} {values['askingPrice.amount']}{' '}
            <span className="text-sm font-normal text-muted-foreground">
              {values['askingPrice.basis'] === 'EQUITY_VALUE' ? copy.review.equityValue : copy.review.enterpriseValue}
              {values['askingPrice.earnOutAmount'] ? ` · ${copy.review.ofWhichEarnOut.replace('{amount}', values['askingPrice.earnOutAmount'])}` : ''}
            </span>
          </span>
        )}
      </div>
      <div className="flex flex-col gap-1 rounded-lg bg-muted p-4">
        <span className="text-xs uppercase tracking-wide text-muted-foreground">{copy.review.dealType}</span>
        <span className="text-base font-semibold">{copy.dealTypes[dealType]}</span>
        <span className="text-muted-foreground">
          <Glossed text={TRANSACTION_TYPE_EXPLANATIONS[dealType]} />
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <span className="font-medium">{copy.review.sources}</span>
        {plan.note ? <p className="text-muted-foreground">{plan.note}</p> : null}
        <ul className="grid gap-2 sm:grid-cols-2">
          {plan.sources.map((source) => (
            <li key={source.kind} className="flex flex-col gap-1 rounded-lg border border-border p-3">
              <span className="font-medium">
                {source.label} · {source.providerLabel}
              </span>
              <span className="text-muted-foreground">
                <Glossed text={source.why} />
              </span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          {copy.review.sourcesNote}
        </p>
      </div>
      {lenses.length > 0 ? (
        <div className="flex flex-col gap-1 rounded-lg border border-border p-3">
          <span className="text-xs uppercase tracking-wide text-muted-foreground">{lensWords.wizard.review}</span>
          <span className="font-medium">{onLenses.length > 0 ? onLenses.map((lens) => lens.title).join(' · ') : lensWords.wizard.reviewNone}</span>
        </div>
      ) : null}
    </div>
  );
}

/** Five steps, one form. The server action re-validates and the API decides. */
export function PactWizard({
  companyTypes,
  personas,
  copy,
  clock,
  lensDefaults = {},
  lensWords,
}: {
  companyTypes: readonly CompanyType[];
  personas: PersonaChoice | null;
  copy: WizardCopy;
  clock: DateFieldClock;
  lensDefaults?: LensDefaults;
  lensWords: LensWords;
}) {
  const [values, setValues] = useState<Values>({
    baseCurrency: 'USD',
    ...(personas ? { persona: personas.defaultPersona } : {}),
    'askingPrice.known': 'yes',
    'askingPrice.basis': 'ENTERPRISE_VALUE',
    'askingPrice.source': 'TEASER',
  });
  const [step, setStep] = useState<WizardStep>('pact');
  const [problem, setProblem] = useState<string | null>(null);
  const [state, action, pending] = useActionState<StartPactState, FormData>(startPact, { error: null });
  const steps = stepsFor(values);
  const index = steps.indexOf(step);
  const set = (key: string, value: string) => {
    setValues((current) => {
      // A lens belongs to its company type (T-218): another type starts from its own lenses at their defaults.
      if (key !== 'seller.companyType') return { ...current, [key]: value };
      const kept = Object.fromEntries(Object.entries(current).filter(([field]) => !field.startsWith('lens.')));
      return { ...kept, [key]: value, ...defaultLensValues(value, lensDefaults) };
    });
    setProblem(null);
  };
  const next = () => {
    const found = problemUpTo(step, values);
    setProblem(found);
    if (!found) setStep(steps[index + 1] ?? step);
  };
  const error = problem ?? state.error;

  return (
    <Card>
      <CardHeader>
        <ol className="flex flex-wrap gap-2 text-xs" aria-label={copy.steps}>
          {steps.map((entry, position) => (
            <li
              key={entry}
              aria-current={entry === step ? 'step' : undefined}
              className={`rounded-full border px-3 py-1 ${
                entry === step ? 'border-indigo-ink font-semibold' : 'border-border text-muted-foreground'
              }`}
            >
              {position + 1}. {copy.stepTitles[entry]}
            </li>
          ))}
        </ol>
        <CardTitle className="pt-2">{copy.stepTitles[step]}</CardTitle>
        <CardDescription>
          {copy.stepDescriptions[step]}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {error ? (
          <p role="alert" className="rounded-md border border-border bg-muted px-3 py-2 text-sm">
            {error}
          </p>
        ) : null}

        {step === 'pact' ? (
          <fieldset className="mb-4 flex flex-col gap-2 text-sm">
            <legend className="mb-1 font-medium">{copy.role.title}</legend>
            <label className="flex items-start gap-2">
              <input type="radio" name="initiatedBy-choice" checked={values['initiatedBy'] !== 'SELLER'} onChange={() => set('initiatedBy', 'BUYER')} />
              <span>
                <span className="font-medium">{copy.role.buying}</span> — {copy.role.buyingDetail}
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="radio" name="initiatedBy-choice" checked={values['initiatedBy'] === 'SELLER'} onChange={() => set('initiatedBy', 'SELLER')} />
              <span>
                <span className="font-medium">{copy.role.selling}</span> — {copy.role.sellingDetail}
              </span>
            </label>
          </fieldset>
        ) : null}
        {step === 'pact' ? (
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
            <Field label={copy.pactName}>
              <input
                className={inputClass}
                value={values['name'] ?? ''}
                onChange={(event) => set('name', event.target.value)}
                placeholder={copy.pactNamePlaceholder}
                maxLength={200}
                autoFocus
              />
            </Field>
            <Field label={copy.baseCurrency}>
              <select
                className={inputClass}
                value={values['baseCurrency']}
                onChange={(event) => set('baseCurrency', event.target.value)}
              >
                {CURRENCIES.map((currency) => (
                  <option key={currency}>{currency}</option>
                ))}
              </select>
            </Field>
          </div>
        ) : null}
        {step === 'buyer' ? <PartyFields key="buyer" role="buyer" values={values} set={set} companyTypes={companyTypes} copy={copy} /> : null}
        {step === 'buyer' && personas ? <PersonaField values={values} set={set} personas={personas} copy={copy} /> : null}
        {step === 'seller' ? <PartyFields key="seller" role="seller" values={values} set={set} companyTypes={companyTypes} copy={copy} /> : null}
        {step === 'lenses' ? <LensFields values={values} set={set} defaults={lensDefaults} words={lensWords} /> : null}
        {step === 'asking' ? <AskingFields values={values} set={set} copy={copy} clock={clock} /> : null}
        {step === 'review' ? <Review values={values} copy={copy} lensWords={lensWords} /> : null}

        <form action={action} className="flex items-center justify-between gap-3 border-t border-border pt-4">
          {Object.entries(values).map(([key, value]) => (
            <input key={key} type="hidden" name={key} value={value} />
          ))}
          <Button
            variant="ghost"
            disabled={index === 0 || pending}
            onClick={() => {
              setProblem(null);
              setStep(steps[index - 1] ?? step);
            }}
          >
            {copy.back}
          </Button>
          {/* Distinct keys: reusing one element would turn the clicked Next into a submit mid-click and skip Review. */}
          {step === 'review' ? (
            <Button key="start" type="submit" disabled={pending}>
              {pending ? copy.starting : copy.start}
            </Button>
          ) : (
            <Button key="next" type="button" onClick={next}>
              {copy.next}
            </Button>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
