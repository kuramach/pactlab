import { COMPANY_TYPES, CONNECT_METHODS, modulesOffered, OWNERSHIPS, PACK_MODULE_IDS, PARTY_ROLES, SOURCE_KINDS } from '@pactlab/domain';
import { z } from 'zod';
import { isoCurrencySchema } from './common';
import { transactionTypeSchema } from './deals';
import { lensStartSchema } from './lenses';

/** Blank form fields arrive as ''; treat them as absent. */
const optionalText = (max: number) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.string().trim().max(max).nullable().default(null),
  );

const partyFields = {
  name: z.string().trim().min(1).max(200),
  ownership: z.enum(OWNERSHIPS),
  ticker: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().toUpperCase() || null : value),
    z.string().regex(/^[A-Z0-9.-]{1,12}$/, 'Ticker symbol').nullable().default(null),
  ),
  exchange: optionalText(40),
  website: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    z.url({ protocol: /^https?$/ }).max(300).nullable().default(null),
  ),
  companyType: z.enum(COMPANY_TYPES).nullable().default(null),
};

/** A public company is named by its ticker; a private one has none. */
function listing<T extends { ownership: string; ticker: string | null; exchange: string | null }>(party: T): T {
  return party.ownership === 'PRIVATE' ? { ...party, ticker: null, exchange: null } : party;
}

const requireTicker = (party: { ownership: string; ticker: string | null }, ctx: z.RefinementCtx) => {
  if (party.ownership === 'PUBLIC' && !party.ticker) {
    ctx.addIssue({ code: 'custom', path: ['ticker'], message: 'A public company needs its ticker' });
  }
};

export const partyInputSchema = z.strictObject(partyFields).superRefine(requireTicker).transform(listing);
export type PartyInput = z.infer<typeof partyInputSchema>;

const ASKING_BASES = ['ENTERPRISE_VALUE', 'EQUITY_VALUE'] as const;
const ASKING_SOURCES = ['TEASER', 'MANAGEMENT', 'LETTER_OF_INTENT', 'BANKER', 'OTHER'] as const;

/** Money typed by people: thousands separators allowed, stored as a decimal string. */
const moneyInput = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim().replaceAll(',', '') : value),
  z.string().regex(/^\d{1,18}(\.\d{1,4})?$/, 'An amount such as 1500000 or 1,500,000.00'),
);

/** The seller's asking price, as quoted. */
export const askingPriceInputSchema = z
  .strictObject({
    amount: moneyInput,
    currency: isoCurrencySchema,
    basis: z.enum(ASKING_BASES),
    source: z.enum(ASKING_SOURCES),
    quotedOn: z.preprocess((value) => (value === '' ? null : value), z.iso.date().nullable().default(null)),
    earnOutAmount: z.preprocess((value) => (value === '' ? null : value), moneyInput.nullable().default(null)),
    note: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
      z.string().trim().max(500).nullable().default(null),
    ),
  })
  .refine((price) => /^0*(\.0*)?$/.test(price.amount) === false, { path: ['amount'], message: 'The asking price must be above zero' });
export type AskingPriceInput = z.infer<typeof askingPriceInputSchema>;

export interface AskingPriceView {
  version: number;
  amount: string;
  currency: string;
  basis: (typeof ASKING_BASES)[number];
  source: (typeof ASKING_SOURCES)[number];
  quotedOn: string | null;
  earnOutAmount: string | null;
  note: string | null;
  recordedBy: string;
  recordedAt: string;
}

export const startPactSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(200),
    baseCurrency: isoCurrencySchema.default('USD'),
    /**
     * Who opens the pact (T-097): BUYER (diligence on a target) or SELLER (the
     * seller runs a bid process and invites bidders; there is no single buyer yet).
     */
    initiatedBy: z.enum(['BUYER', 'SELLER']).default('BUYER'),
    buyer: partyInputSchema.nullable().default(null),
    seller: partyInputSchema,
    /** Optional: the asking price may not be known when the Pact starts. */
    askingPrice: askingPriceInputSchema.nullable().default(null),
    /**
     * The winning bidder's own diligence pact (T-097): the seller-led sale it
     * came from. Accepted only if the caller won that sale.
     */
    linkedSale: z.strictObject({ organizationId: z.uuid(), dealId: z.uuid() }).nullable().default(null),
    /** The buyer's deal-making style (T-105; mirrors `BUYER_PERSONAS` in `@pactlab/calculations`); null follows the organization default. Buyer-led pacts only. */
    persona: z.enum(['QUALITY_COMPOUNDER', 'VALUE_INVESTOR', 'GRAVE_DANCER']).nullable().default(null),
    /** Optional pack modules (T-199, T-210): the AI-platform module on a pharma and biotech pact, the dental practice variant on a small clinics pact. Only the seller's pack's. */
    packModules: z.array(z.enum(PACK_MODULE_IDS)).max(PACK_MODULE_IDS.length).default([]),
    /**
     * The starting lens selection made at creation (T-218): every lens offered to the seller's company type, on or
     * off. Null: none was shown, and the pact follows the organization's defaults.
     */
    lenses: lensStartSchema.nullable().default(null),
  })
  .superRefine((pact, ctx) => {
    if (pact.initiatedBy === 'BUYER' && !pact.buyer) ctx.addIssue({ code: 'custom', path: ['buyer'], message: 'Say who is buying' });
    if (!pact.seller.companyType) {
      ctx.addIssue({ code: 'custom', path: ['seller', 'companyType'], message: 'Say what kind of company the seller is' });
    }
    const offered = modulesOffered(pact.seller.companyType).map((module) => module.id);
    for (const id of pact.packModules) if (!offered.includes(id)) ctx.addIssue({ code: 'custom', path: ['packModules'], message: `${id} does not apply to this kind of company` });
  });
export type StartPactCommand = z.infer<typeof startPactSchema>;

export const updatePartySchema = z
  .strictObject({
    name: partyFields.name.optional(),
    ownership: partyFields.ownership.optional(),
    ticker: partyFields.ticker.optional(),
    exchange: partyFields.exchange.optional(),
    website: partyFields.website.optional(),
    companyType: z.enum(COMPANY_TYPES).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one field');
export type UpdatePartyCommand = z.infer<typeof updatePartySchema>;

export const partyParamsSchema = z.strictObject({
  dealId: z.uuid(),
  role: z.enum(PARTY_ROLES).or(z.enum(['buyer', 'seller']).transform((role) => role.toUpperCase() as 'BUYER' | 'SELLER')),
});

export const dealPartySchema = z.object({
  role: z.enum(PARTY_ROLES),
  name: z.string(),
  ownership: z.enum(OWNERSHIPS),
  ticker: z.string().nullable(),
  exchange: z.string().nullable(),
  website: z.string().nullable(),
  companyType: z.enum(COMPANY_TYPES).nullable(),
  updatedAt: z.iso.datetime(),
});
export type DealPartyView = z.infer<typeof dealPartySchema>;

export const dealPartiesResponseSchema = z.object({
  items: z.array(dealPartySchema),
  /** What the parties' ownership implies now; differs from the deal's fixed type after a correction. */
  derivedTransactionType: transactionTypeSchema.nullable(),
  transactionType: transactionTypeSchema,
});
export type DealPartiesResponse = z.infer<typeof dealPartiesResponseSchema>;

export const sourcePlanItemSchema = z.object({
  kind: z.enum(SOURCE_KINDS),
  label: z.string(),
  provider: z.string(),
  providerLabel: z.string(),
  why: z.string(),
  produces: z.string(),
  upload: z.object({ format: z.enum(['CSV', 'FILES']), label: z.string() }).nullable(),
  methods: z.array(z.object({ method: z.enum(CONNECT_METHODS), availability: z.enum(['AVAILABLE', 'NEXT']) })),
  /** Existing connections that feed this source. */
  connections: z.array(
    z.object({
      id: z.uuid(),
      provider: z.string(),
      displayName: z.string(),
      mode: z.enum(['FIXTURE', 'LIVE']),
      lastSyncStatus: z.string().nullable(),
    }),
  ),
  status: z.enum(['NOT_CONNECTED', 'CONNECTED']),
});

/** The pact's pack modules (T-199): set at creation or here, by the deal lead; audited. */
export const packModulesSchema = z.strictObject({ modules: z.array(z.enum(PACK_MODULE_IDS)).max(PACK_MODULE_IDS.length) });
export type PackModulesCommand = z.infer<typeof packModulesSchema>;

export const packModuleViewSchema = z.object({ id: z.enum(PACK_MODULE_IDS), label: z.string(), description: z.string(), on: z.boolean() });
export type PackModuleView = z.infer<typeof packModuleViewSchema>;

export const sourcePlanResponseSchema = z.object({
  /** Null when the deal predates Pacts and nobody has described the seller. */
  companyType: z.enum(COMPANY_TYPES).nullable(),
  /** The modules the seller's pack offers, and which are on (T-199); empty where none applies. */
  modules: z.array(packModuleViewSchema).optional(),
  packAvailable: z.boolean(),
  note: z.string().nullable(),
  sources: z.array(sourcePlanItemSchema),
});
export type SourcePlanResponse = z.infer<typeof sourcePlanResponseSchema>;
