import { D, parseDecimal } from '../../metrics/decimal';
import { INVOICE_LINE, percent, revenueConcentrationRule, rowMonth } from '../common';
import { dateIn } from '../fintech/payments';
import type { DriverSpec } from '../history';
import type { PackMetric } from '../metrics-types';
import { MAX_CITED, sentences, type PackRule, type PackRuleEvidence, type PackRulePage, type PackRuleProposal, type PackRuleQuote } from '../rule-types';
import { holdWindow, PROGRAMME, SCIENTIST } from './pipeline';

/**
 * The AI-platform module of the pharma and biotech pack (T-199, ADR 0078), deterministic and decimal-only:
 * the dataset and model registers (metadata only — never the data, sequences, structures or compounds), the
 * code activity the Software & SaaS GitHub connector already records (`code.contributor_activity`, pseudonymous
 * keys and counts), the billing lines of platform partnerships and the documents. Each check drafts a finding
 * that cites the rows and sentences behind it; a person decides. Changing a rule is a new
 * PHARMA_PLATFORM_VERSION, never a silent edit.
 */
export const PHARMA_PLATFORM_VERSION = 'pharma-platform-1';
export const PLATFORM_DATASET = 'pharma.dataset';
export const PLATFORM_MODEL = 'pharma.model';
/** Recorded by the GitHub connector (packages/connectors/src/github/evidence.ts); read, never rebuilt. */
export const PLATFORM_CODE_ACTIVITY = 'code.contributor_activity';

/** Lab-confirmed results short of the claim when the lab hit rate is below this share of the claimed one. */
export const VALIDATION_SHORTFALL_SHARE = '0.5';
/** One contributor holding this share of the commits, or two together holding `TOP_TWO_SHARE`, is concentration. */
export const TOP_CONTRIBUTOR_SHARE = '0.5';
export const TOP_TWO_SHARE = '0.8';
/** Below this many commits the code history is too thin to read a share from. */
export const MIN_COMMITS = 20;
/** One lead (by pseudonymous reference) on this share of the models, two or more of them, is concentration. */
export const MODEL_LEAD_SHARE = '0.5';
/** One partner holding this share of the latest month's platform collaboration revenue. */
export const PLATFORM_PARTNER_SHARE = '0.6';

type Decimal = InstanceType<typeof D>;
const text = (row: PackRuleEvidence, field: string) => (row.canonical[field] ?? '').trim();
const dec = (value: string) => parseDecimal(value.replaceAll(',', '').trim()) ?? null;
const cap = (value: string) => (value.length > 400 ? value.slice(0, 400) : value);
const quoteOf = (page: PackRulePage, sentence: string): PackRuleQuote => ({ documentId: page.documentId, pageNumber: page.pageNumber, quote: cap(sentence) });
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const mentions = (sentence: string, token: string) => token !== '' && new RegExp(`(?<![A-Za-z0-9-])${escape(token)}(?![A-Za-z0-9])`, 'i').test(sentence);
const list = (value: string) => value.split(/[;|]/).map((item) => item.trim()).filter(Boolean);
const yes = (value: string) => /^(?:y|yes|true|1)$/i.test(value);
const no = (value: string) => /^(?:n|no|false|0)$/i.test(value);

/**
 * Readable documents' sentences, never the paged extracts PDF: it repeats every register row, and a register
 * must never verify itself (packs.md, T-163).
 */
function documentSentences(pages: readonly PackRulePage[]): { page: PackRulePage; sentence: string }[] {
  const byDocument = new Map<string, PackRulePage[]>();
  for (const page of pages) byDocument.set(page.documentId, [...(byDocument.get(page.documentId) ?? []), page]);
  return [...byDocument.values()].flatMap((own) => {
    const ordered = [...own].sort((a, b) => a.pageNumber - b.pageNumber);
    const heading = sentences(ordered[0]?.text ?? '')[0] ?? '';
    if (/data-room extracts/i.test(heading)) return [];
    return ordered.flatMap((page) => sentences(page.text).map((sentence) => ({ page, sentence })));
  });
}

// ------------------------------------------------------------------ the registers

export type CommercialUse = 'YES' | 'NO' | 'UNCLEAR';

export interface PlatformDataset {
  readonly evidenceId: string;
  readonly datasetId: string;
  readonly name: string;
  readonly kind: string;
  readonly source: string;
  readonly owner: string;
  readonly licence: string;
  /** What the register says, or what the licence says when the register is silent; UNCLEAR when neither does. */
  readonly commercialUse: CommercialUse;
  readonly humanSubjects: boolean;
  readonly consentBasis: string;
}

/** A licence that bars commercial use, read from its text (never from a dataset's or a model's name). */
const NON_COMMERCIAL = /\b(?:NC|non-?commercial|research(?: use)? only|academic(?: use)? only|not for commercial)\b/i;

export function platformDatasets(evidence: readonly PackRuleEvidence[]): PlatformDataset[] {
  return evidence
    .filter((row) => row.evidenceType === PLATFORM_DATASET && text(row, 'dataset_id'))
    .map((row) => {
      const stated = text(row, 'commercial_use');
      const licence = text(row, 'licence');
      const commercialUse: CommercialUse = yes(stated) ? (NON_COMMERCIAL.test(licence) ? 'UNCLEAR' : 'YES') : no(stated) ? 'NO' : NON_COMMERCIAL.test(licence) ? 'NO' : 'UNCLEAR';
      return {
        evidenceId: row.id,
        datasetId: text(row, 'dataset_id'),
        name: text(row, 'name'),
        kind: text(row, 'kind'),
        source: text(row, 'source').toLowerCase(),
        owner: text(row, 'owner'),
        licence,
        commercialUse,
        humanSubjects: yes(text(row, 'human_subjects')),
        consentBasis: text(row, 'consent_basis'),
      };
    })
    .sort((a, b) => a.datasetId.localeCompare(b.datasetId));
}

export interface PlatformModel {
  readonly evidenceId: string;
  readonly modelId: string;
  readonly name: string;
  readonly purpose: string;
  readonly commercial: boolean;
  readonly trainingDatasets: readonly string[];
  readonly thirdParty: boolean;
  readonly weightsLicence: string;
  readonly licenceSource: string;
  readonly owner: string;
  readonly leadRef: string;
  readonly claim: string;
  readonly claimedHitRate: Decimal | null;
  readonly labTested: Decimal | null;
  readonly labConfirmed: Decimal | null;
  readonly labEvidence: readonly string[];
}

export function platformModels(evidence: readonly PackRuleEvidence[]): PlatformModel[] {
  return evidence
    .filter((row) => row.evidenceType === PLATFORM_MODEL && text(row, 'model_id'))
    .map((row) => ({
      evidenceId: row.id,
      modelId: text(row, 'model_id'),
      name: text(row, 'name'),
      purpose: text(row, 'purpose'),
      commercial: yes(text(row, 'commercial')),
      trainingDatasets: list(text(row, 'training_datasets')),
      thirdParty: /third/i.test(text(row, 'weights')),
      weightsLicence: text(row, 'weights_licence'),
      licenceSource: text(row, 'licence_source'),
      owner: text(row, 'owner'),
      leadRef: text(row, 'lead_ref'),
      claim: text(row, 'claim'),
      claimedHitRate: dec(text(row, 'claimed_hit_rate')),
      labTested: dec(text(row, 'lab_tested')),
      labConfirmed: dec(text(row, 'lab_confirmed')),
      labEvidence: list(text(row, 'lab_evidence')),
    }))
    .sort((a, b) => a.modelId.localeCompare(b.modelId));
}

/** A model's training datasets, matched to the register by id or by name. */
export function trainingDatasets(model: PlatformModel, register: readonly PlatformDataset[]): { reference: string; dataset: PlatformDataset | null }[] {
  return model.trainingDatasets.map((reference) => ({
    reference,
    dataset: register.find((entry) => entry.datasetId.toLowerCase() === reference.toLowerCase() || entry.name.toLowerCase() === reference.toLowerCase()) ?? null,
  }));
}

const label = (dataset: PlatformDataset) => `${dataset.datasetId} (${dataset.name})`;

// ------------------------------------------------------------------ data rights

/** A use restriction an agreement states: a purpose limit, a non-commercial clause or a bar on use. */
const RESTRICTION = /\b(?:solely for|only for|for (?:internal )?research purposes|non-?commercial|shall not (?:use|exploit|commerciali[sz]e)|may not (?:be )?(?:use|used|exploit|exploited|commerciali[sz]ed)|not be used (?:for|to)|no right to commerciali[sz]e)\b/i;

export interface DataRightsCheck {
  readonly kind: 'NON_COMMERCIAL' | 'UNCLEAR' | 'AGREEMENT_RESTRICTS' | 'NO_CONSENT';
  readonly dataset: PlatformDataset;
  /** The commercial models it feeds (rights checks), empty for a consent gap. */
  readonly models: readonly PlatformModel[];
  readonly quote: PackRuleQuote | null;
}

/**
 * The data-rights checks: a dataset whose commercial use is barred or unclear feeding a model used commercially;
 * a partner's dataset whose agreement restricts its use (read in the documents, by the dataset's name or id);
 * human-subject data with no consent basis recorded.
 */
export function dataRights(evidence: readonly PackRuleEvidence[], pages: readonly PackRulePage[]): DataRightsCheck[] {
  const register = platformDatasets(evidence);
  const platform = platformModels(evidence);
  const feeds = (dataset: PlatformDataset) => platform.filter((model) => model.commercial && trainingDatasets(model, register).some((entry) => entry.dataset === dataset));
  const said = documentSentences(pages);
  const checks: DataRightsCheck[] = [];
  for (const dataset of register) {
    const commercial = feeds(dataset);
    if (commercial.length > 0 && dataset.commercialUse !== 'YES') checks.push({ kind: dataset.commercialUse === 'NO' ? 'NON_COMMERCIAL' : 'UNCLEAR', dataset, models: commercial, quote: null });
    if (dataset.source === 'partner') {
      const hit = said.find(({ sentence }) => (mentions(sentence, dataset.datasetId) || mentions(sentence, dataset.name)) && RESTRICTION.test(sentence));
      if (hit) checks.push({ kind: 'AGREEMENT_RESTRICTS', dataset, models: commercial, quote: quoteOf(hit.page, hit.sentence) });
    }
    if (dataset.humanSubjects && !dataset.consentBasis) checks.push({ kind: 'NO_CONSENT', dataset, models: [], quote: null });
  }
  return checks;
}

function dataRightsProposal(check: DataRightsCheck): PackRuleProposal {
  const { dataset } = check;
  const fed = check.models.map((model) => `${model.modelId} (${model.name})`).join(', ');
  const evidenceIds = [dataset.evidenceId, ...check.models.map((model) => model.evidenceId)].slice(0, MAX_CITED);
  if (check.kind === 'NO_CONSENT')
    return {
      key: `${dataset.datasetId}:no-consent`,
      domain: 'REGULATORY',
      title: `Human-subject data without a recorded consent basis: ${dataset.datasetId}`,
      description: `The dataset register marks ${label(dataset)} as human-subject data and records no consent or legal basis for it. Ask for the consent forms, the ethics approval or the legal basis before relying on any model trained on it.`,
      severity: 'HIGH',
      confidence: 'HIGH',
      direction: 0,
      directionRationale: 'A consent gap is closed by evidence or remediation before closing (a condition or a covenant), not priced.',
      evidenceIds,
      quotes: [],
    };
  if (check.kind === 'AGREEMENT_RESTRICTS')
    return {
      key: `${dataset.datasetId}:agreement-restricts`,
      domain: 'LEGAL',
      title: `Partner agreement restricts the use of ${dataset.datasetId}`,
      description: `${label(dataset)} comes from a partner${dataset.owner ? ` (${dataset.owner})` : ''}, and its agreement says: “${check.quote?.quote ?? ''}”${fed ? ` The register lists it in the training data of ${fed}, used commercially.` : ''} Read the clause with counsel before the models it feeds are valued as the company's own.`,
      severity: fed ? 'HIGH' : 'MEDIUM',
      confidence: 'HIGH',
      direction: -1,
      pricedRisk: null,
      directionRationale: 'Value resting on data the company may not use freely: re-licensing, retraining or a narrower case, priced by the reviewer.',
      evidenceIds,
      quotes: check.quote ? [check.quote] : [],
    };
  const barred = check.kind === 'NON_COMMERCIAL';
  return {
    key: `${dataset.datasetId}:${barred ? 'non-commercial' : 'unclear'}`,
    domain: 'LEGAL',
    title: barred ? `Non-commercial dataset feeds a commercial model: ${dataset.datasetId}` : `Commercial rights unclear for a dataset feeding a commercial model: ${dataset.datasetId}`,
    description:
      `${label(dataset)} is held under ${dataset.licence ? `“${dataset.licence}”` : 'no recorded licence'}${barred ? ', which does not allow commercial use' : ', and the register does not say whether commercial use is allowed'}. ` +
      `The model register lists it in the training data of ${fed}, used commercially. ${barred ? 'A model trained on it may not be exploitable as it stands: ask for a commercial licence or a retrained model.' : 'Ask for the licence terms before relying on the model.'}`,
    severity: barred ? 'HIGH' : 'MEDIUM',
    confidence: 'HIGH',
    direction: barred ? -1 : 0,
    ...(barred ? { pricedRisk: null } : {}),
    directionRationale: barred
      ? 'The commercial model rests on data it may not use commercially: a licence fee, retraining cost or narrower case, priced by the reviewer.'
      : 'Unclear rights are a gap to close with the licence itself, neither priced nor relied on.',
    evidenceIds,
    quotes: [],
  };
}

export const PHARMA_PLATFORM_DATA_RIGHTS: PackRule = {
  id: 'pharma-platform-data-rights',
  version: '1',
  evidenceTypes: [PLATFORM_DATASET, PLATFORM_MODEL],
  readsDocuments: true,
  detect: ({ evidence, pages }) => dataRights(evidence, pages).map(dataRightsProposal),
};

// ------------------------------------------------------------------ provenance

/** A dataset with no recorded source or owner, or a model with no recorded owner. */
export const PHARMA_PLATFORM_PROVENANCE: PackRule = {
  id: 'pharma-platform-provenance',
  version: '1',
  evidenceTypes: [PLATFORM_DATASET, PLATFORM_MODEL],
  detect: ({ evidence }) => [
    ...platformDatasets(evidence).flatMap((dataset): PackRuleProposal[] => {
      const missing = [dataset.source ? null : 'source', dataset.owner ? null : 'owner'].filter(Boolean);
      return missing.length === 0
        ? []
        : [
            {
              key: `dataset:${dataset.datasetId}:provenance`,
              domain: 'LEGAL',
              title: `No recorded provenance: ${dataset.datasetId}`,
              description: `The dataset register records no ${missing.join(' or ')} for ${label(dataset)}. Without it, who may use the data, and on what terms, cannot be checked.`,
              severity: 'MEDIUM',
              confidence: 'HIGH',
              direction: 0,
              directionRationale: 'A provenance gap to close with the seller, neither priced nor relied on.',
              evidenceIds: [dataset.evidenceId],
            },
          ];
    }),
    ...platformModels(evidence).flatMap((model): PackRuleProposal[] =>
      model.owner
        ? []
        : [
            {
              key: `model:${model.modelId}:provenance`,
              domain: 'LEGAL',
              title: `No recorded provenance: ${model.modelId}`,
              description: `The model register records no owner for ${model.modelId} (${model.name}). Whether the company owns it, or uses someone else's, cannot be checked.`,
              severity: 'MEDIUM',
              confidence: 'HIGH',
              direction: 0,
              directionRationale: 'A provenance gap to close with the seller, neither priced nor relied on.',
              evidenceIds: [model.evidenceId],
            },
          ],
    ),
  ],
};

// ------------------------------------------------------------------ validation

const HIT_RATE = /\bhit rate\b[^.%]*?(\d{1,3}(?:\.\d+)?)\s?%|(\d{1,3}(?:\.\d+)?)\s?%\s+hit rate\b/i;
const AI_DISCOVERED = /\b(?:AI-discovered|discovered (?:by|with|using) (?:our|the) (?:AI|platform|model)|AI-designed)\b/i;

export type ValidationStatus = 'UNVERIFIED' | 'CONTRADICTED' | 'SUPPORTED';

export interface ValidationCheck {
  readonly model: PlatformModel;
  readonly status: ValidationStatus;
  /** The claimed hit rate: the register's, else a document's. */
  readonly claimed: Decimal | null;
  /** Lab-confirmed ÷ lab-tested, when the lab tested any. */
  readonly labRate: Decimal | null;
  /** Programmes the pipeline says the model discovered. */
  readonly programmes: readonly { readonly programme: string; readonly evidenceId: string }[];
  readonly quotes: readonly PackRuleQuote[];
}

/**
 * Each model's validation claim — the register's claim or hit rate, a document naming the model with a hit rate
 * or an "AI-discovered" claim, a pipeline programme the pipeline says it discovered — against the lab evidence:
 * none recorded is UNVERIFIED; a lab hit rate below VALIDATION_SHORTFALL_SHARE of the claimed one is CONTRADICTED.
 */
export function validationChecks(evidence: readonly PackRuleEvidence[], pages: readonly PackRulePage[]): ValidationCheck[] {
  const said = documentSentences(pages);
  const pipeline = evidence.filter((row) => row.evidenceType === PROGRAMME && text(row, 'discovered_by'));
  return platformModels(evidence).flatMap((model): ValidationCheck[] => {
    const named = (sentence: string) => mentions(sentence, model.name) || mentions(sentence, model.modelId);
    const rateQuote = said.find(({ sentence }) => named(sentence) && HIT_RATE.test(sentence));
    const discoveredQuotes = said.filter(({ sentence }) => named(sentence) && AI_DISCOVERED.test(sentence));
    const programmes = pipeline
      .filter((row) => list(text(row, 'discovered_by')).some((by) => by.toLowerCase() === model.modelId.toLowerCase() || by.toLowerCase() === model.name.toLowerCase()))
      .map((row) => ({ programme: text(row, 'programme'), evidenceId: row.id }));
    const stated = rateQuote ? HIT_RATE.exec(rateQuote.sentence) : null;
    const fromDocument = stated ? dec(stated[1] ?? stated[2] ?? '')?.div(100) ?? null : null;
    const claimed = model.claimedHitRate ?? fromDocument;
    const claims = Boolean(model.claim || claimed || programmes.length > 0 || discoveredQuotes.length > 0);
    if (!claims) return [];
    const quotes = [...(rateQuote ? [quoteOf(rateQuote.page, rateQuote.sentence)] : []), ...discoveredQuotes.slice(0, 2).map((entry) => quoteOf(entry.page, entry.sentence))];
    const tested = model.labTested && model.labTested.gt(0) ? model.labTested : null;
    const labRate = tested ? (model.labConfirmed ?? new D(0)).div(tested) : null;
    const hasLab = model.labEvidence.length > 0 && labRate !== null;
    const status: ValidationStatus = !hasLab ? 'UNVERIFIED' : claimed && labRate.lt(claimed.times(VALIDATION_SHORTFALL_SHARE)) ? 'CONTRADICTED' : 'SUPPORTED';
    return [{ model, status, claimed, labRate, programmes, quotes }];
  });
}

const claimWords = (check: ValidationCheck) =>
  [check.claimed ? `a hit rate of ${percent(check.claimed)}` : null, check.model.claim && !check.claimed ? `“${check.model.claim}”` : null, check.programmes.length ? `the discovery of ${check.programmes.map((entry) => entry.programme).join(', ')}` : null]
    .filter(Boolean)
    .join(' and ');

export const PHARMA_PLATFORM_VALIDATION: PackRule = {
  id: 'pharma-platform-validation',
  version: '1',
  evidenceTypes: [PLATFORM_MODEL, PROGRAMME],
  readsDocuments: true,
  // A document may state the claim or the lab results: until any has been read (an import before the data room), wait for them.
  detect: ({ evidence, pages }) =>
    (pages.length === 0 ? [] : validationChecks(evidence, pages)).flatMap((check): PackRuleProposal[] => {
      if (check.status === 'SUPPORTED') return [];
      const { model } = check;
      const statement = `${model.modelId} (${model.name}) is credited with ${claimWords(check)}`;
      const evidenceIds = [model.evidenceId, ...check.programmes.map((entry) => entry.evidenceId)].slice(0, MAX_CITED);
      if (check.status === 'UNVERIFIED') {
        const rationale = 'The model register records no lab evidence (assay or experiment ids and lab-tested results) for it.';
        return [
          {
            key: `${model.modelId}:validation:unverified`,
            domain: 'OPERATIONAL',
            title: `AI claim without lab evidence: ${model.modelId}`,
            description: `${statement}. ${rationale} Ask for the assay results before the claim carries any value.`,
            severity: 'MEDIUM',
            confidence: 'HIGH',
            direction: 0,
            directionRationale: 'An unverified claim is a gap, neither priced nor relied on.',
            evidenceIds,
            quotes: check.quotes,
            claim: { statement, status: 'UNVERIFIED', rationale },
          },
        ];
      }
      const rationale = `The lab confirmed ${model.labConfirmed?.toFixed(0) ?? '0'} of ${model.labTested?.toFixed(0) ?? '0'} tested (${percent(check.labRate ?? new D(0))}; ${model.labEvidence.join(', ')}), under ${percent(new D(VALIDATION_SHORTFALL_SHARE))} of the claimed rate.`;
      return [
        {
          key: `${model.modelId}:validation:short`,
          domain: 'OPERATIONAL',
          title: `Lab results fall short of the AI claim: ${model.modelId}`,
          description: `${statement}. ${rationale} Pactlab compares the counts only; what the shortfall means for the programmes is the reviewer's judgment.`,
          severity: 'HIGH',
          confidence: 'HIGH',
          direction: -1,
          pricedRisk: null,
          directionRationale: 'The platform is valued on a productivity the lab does not support; price it at the lab rate in the scenarios.',
          evidenceIds,
          quotes: check.quotes,
          claim: { statement, status: 'CONTRADICTED', rationale },
        },
      ];
    }),
};

// ------------------------------------------------------------------ third-party model licences

export type LicenceTerms = 'PERMISSIVE' | 'ATTRIBUTION' | 'SHARE_ALIKE' | 'NON_COMMERCIAL' | 'UNRECOGNISED' | 'NOT_RECORDED';

/**
 * What a recorded licence requires, read from its text as the register records it from the official source:
 * never assumed from the model's name. Permissive licences (MIT, BSD, Apache-2.0) carry notice duties only.
 */
export function licenceTerms(licence: string): LicenceTerms {
  if (!licence.trim()) return 'NOT_RECORDED';
  if (NON_COMMERCIAL.test(licence) || /\bterms of use\b.*\bnon/i.test(licence)) return 'NON_COMMERCIAL';
  if (/\b(?:A?GPL|LGPL|MPL|share-?alike|copyleft|OpenRAIL|RAIL)\b|-SA\b/i.test(licence)) return 'SHARE_ALIKE';
  if (/\bCC[- ]?BY\b|\battribution\b/i.test(licence)) return 'ATTRIBUTION';
  if (/\b(?:MIT|BSD(?:-\d-Clause)?|Apache(?:-| )2\.0|ISC|CC0|Unlicense)\b/i.test(licence)) return 'PERMISSIVE';
  return 'UNRECOGNISED';
}

export const PHARMA_PLATFORM_MODEL_LICENCE: PackRule = {
  id: 'pharma-platform-model-licence',
  version: '1',
  evidenceTypes: [PLATFORM_MODEL],
  detect: ({ evidence }) =>
    platformModels(evidence)
      .filter((model) => model.thirdParty)
      .flatMap((model): PackRuleProposal[] => {
        const terms = licenceTerms(model.weightsLicence);
        const who = `${model.modelId} (${model.name}${model.owner ? `, from ${model.owner}` : ''})`;
        const base = { domain: 'LEGAL' as const, confidence: 'HIGH' as const, evidenceIds: [model.evidenceId] };
        if (terms === 'NOT_RECORDED' || terms === 'UNRECOGNISED')
          return [
            {
              ...base,
              key: `${model.modelId}:licence:${terms.toLowerCase()}`,
              title: terms === 'NOT_RECORDED' ? `Third-party model licence not recorded: ${model.modelId}` : `Third-party model licence to read: ${model.modelId}`,
              description: `${who} uses third-party weights ${terms === 'NOT_RECORDED' ? 'and the register records no licence for them' : `under “${model.weightsLicence}”, terms Pactlab does not recognise`}. Read the licence at its official source and record it there; never assume it from the model's name.`,
              severity: 'MEDIUM',
              direction: 0,
              directionRationale: 'A licence to read and record, neither priced nor relied on.',
            },
          ];
        if (!model.licenceSource)
          return [
            {
              ...base,
              key: `${model.modelId}:licence:unsourced`,
              title: `Third-party model licence not checked at its source: ${model.modelId}`,
              description: `${who} is recorded under “${model.weightsLicence}”, with no source for that licence. Check it against the model's official licence file or terms page and record where it was read.`,
              severity: 'LOW',
              direction: 0,
              directionRationale: 'A source to record before the licence is relied on, not a price term.',
            },
          ];
        if (terms === 'PERMISSIVE') return [];
        const restricts = terms === 'NON_COMMERCIAL' ? 'restricts commercial use' : terms === 'SHARE_ALIKE' ? 'requires derived work to be shared on the same terms' : 'requires attribution';
        return [
          {
            ...base,
            key: `${model.modelId}:licence:${terms.toLowerCase()}`,
            title: `Third-party model licence ${restricts}: ${model.modelId}`,
            description: `${who} uses third-party weights under “${model.weightsLicence}” (read at ${model.licenceSource}), which ${restricts}.${model.commercial ? ' The register marks the model as used commercially.' : ''}`,
            severity: terms === 'NON_COMMERCIAL' && model.commercial ? 'HIGH' : terms === 'ATTRIBUTION' ? 'LOW' : 'MEDIUM',
            direction: terms === 'ATTRIBUTION' ? 0 : -1,
            ...(terms === 'ATTRIBUTION' ? {} : { pricedRisk: null }),
            directionRationale:
              terms === 'ATTRIBUTION'
                ? 'Attribution is a compliance step for the integration plan, not a price term.'
                : 'Commercial use or ownership of derived work is limited by a third party: a licence, a replacement model or a narrower case, priced by the reviewer.',
          },
        ];
      }),
};

// ------------------------------------------------------------------ key people

export interface CodeConcentration {
  readonly commits: number;
  readonly contributors: number;
  /** Pseudonymous keys (rule 7), largest first. */
  readonly top: readonly { readonly key: string; readonly commits: number; readonly share: Decimal }[];
  readonly evidenceIds: readonly string[];
  readonly lookbackMonths: string | null;
}

/** Commits per pseudonymous contributor across every connected repository, from the GitHub connector's monthly aggregates. */
export function codeConcentration(evidence: readonly PackRuleEvidence[]): CodeConcentration | null {
  const rows = evidence.filter((row) => row.evidenceType === PLATFORM_CODE_ACTIVITY && text(row, 'contributorKey'));
  if (rows.length === 0) return null;
  const byKey = new Map<string, { commits: number; ids: string[] }>();
  for (const row of rows) {
    const key = text(row, 'contributorKey');
    const entry = byKey.get(key) ?? { commits: 0, ids: [] };
    entry.commits += Number(text(row, 'commits')) || 0;
    entry.ids.push(row.id);
    byKey.set(key, entry);
  }
  const commits = [...byKey.values()].reduce((total, entry) => total + entry.commits, 0);
  if (commits === 0) return null;
  const ranked = [...byKey.entries()].sort((a, b) => b[1].commits - a[1].commits || a[0].localeCompare(b[0]));
  return {
    commits,
    contributors: byKey.size,
    top: ranked.slice(0, 2).map(([key, entry]) => ({ key, commits: entry.commits, share: new D(entry.commits).div(commits) })),
    evidenceIds: ranked.slice(0, 2).flatMap(([, entry]) => entry.ids),
    lookbackMonths: rows.map((row) => text(row, 'lookbackMonths')).find(Boolean) ?? null,
  };
}

const RETENTION = /\b(?:retention|employment|consulting|non-?compete|non-?solicitation)\s+(?:agreement|arrangement|bonus|covenant|letter)s?\b/i;
const NEGATED = /\b(?:no|not|none|without|nor|never)\b/i;

/**
 * The people the platform depends on, one draft per independent signal (T-164): the code — one contributor (or two)
 * behind most of the commits, from the connector's pseudonymous aggregates — and the models — one lead (by
 * pseudonymous reference) on most of the model register, joined with the key-scientist rule's R&D roster and
 * cleared by a retention agreement on file. The code is often connected after the registers are imported, so each
 * part is keyed on its own and never left stale by the other.
 */
export const PHARMA_PLATFORM_KEY_PEOPLE: PackRule = {
  id: 'pharma-platform-key-people',
  version: '1',
  evidenceTypes: [PLATFORM_CODE_ACTIVITY, PLATFORM_MODEL, SCIENTIST],
  readsDocuments: true,
  // A retention agreement on file clears the model lead: until any document has been read, wait for them.
  detect: ({ evidence, pages }) => {
    if (pages.length === 0) return [];
    const proposals: PackRuleProposal[] = [];
    const code = codeConcentration(evidence);
    const [first, second] = code?.top ?? [];
    if (code && code.commits >= MIN_COMMITS && first && (first.share.gte(TOP_CONTRIBUTOR_SHARE) || (second && first.share.plus(second.share).gte(TOP_TWO_SHARE)))) {
      const one = first.share.gte(TOP_CONTRIBUTOR_SHARE) || !second;
      const window = code.lookbackMonths ? `, ${code.lookbackMonths === '0' ? 'all history' : `the last ${code.lookbackMonths} months`}` : '';
      proposals.push({
        key: 'platform:code-concentration',
        domain: 'PEOPLE',
        title: 'Platform code concentrated in one or two engineers',
        description:
          `${one ? `One contributor (pseudonymous key ${first.key}) wrote ${percent(first.share)}` : `Two contributors (pseudonymous keys ${first.key} and ${second?.key ?? ''}) wrote ${percent(first.share.plus(second?.share ?? 0))}`} ` +
          `of the ${code.commits} commits in the connected repositories (${code.contributors} contributors${window}). ` +
          'A retention risk for the platform’s code, read from pseudonymous aggregates only — never a ranking of a person. Identify and assess retention through the consent-gated people workflow.',
        severity: 'MEDIUM',
        confidence: 'HIGH',
        direction: -1,
        pricedRisk: null,
        directionRationale: 'The platform’s code depends on few people; a retention arrangement or holdback the reviewer prices.',
        evidenceIds: code.evidenceIds.slice(0, MAX_CITED),
        quotes: [],
      });
    }
    const platform = platformModels(evidence);
    const leads = new Map<string, PlatformModel[]>();
    for (const model of platform) if (model.leadRef) leads.set(model.leadRef, [...(leads.get(model.leadRef) ?? []), model]);
    const [lead, led = []] = [...leads.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0] ?? [];
    if (lead && led.length >= 2 && new D(led.length).div(platform.length).gte(MODEL_LEAD_SHARE)) {
      const retained = documentSentences(pages).find(({ sentence }) => mentions(sentence, lead) && RETENTION.test(sentence) && !NEGATED.test(sentence));
      // Joined with the key-scientist rule: the lead's R&D roster entry, when the roster names them.
      const scientist = evidence.find((row) => row.evidenceType === SCIENTIST && text(row, 'scientist_ref').toLowerCase() === lead.toLowerCase());
      if (!retained)
        proposals.push({
          key: `${lead}:model-lead`,
          domain: 'PEOPLE',
          title: `Platform models depend on one ML lead: ${lead}`,
          description:
            `${lead} leads ${led.length} of the ${platform.length} models in the model register (${led.map((model) => `${model.modelId} ${model.name}`).join(', ')}), and no document names a retention, employment or non-compete agreement for them.` +
            (scientist ? ` The R&D roster lists ${lead} too: ${text(scientist, 'programmes_led')} programmes led, ${text(scientist, 'patent_families')} patent families as inventor.` : '') +
            ' A retention risk for the models, never a ranking of the person.',
          severity: 'MEDIUM',
          confidence: 'HIGH',
          direction: -1,
          pricedRisk: null,
          directionRationale: 'The models depend on one person with no retention on file; a retention arrangement or holdback the reviewer prices.',
          evidenceIds: [...led.map((model) => model.evidenceId), ...(scientist ? [scientist.id] : [])].slice(0, MAX_CITED),
          quotes: [],
        });
    }
    return proposals;
  },
};

// ------------------------------------------------------------------ platform economics

const COMPUTE = /\b(?:compute|cloud|GPU|accelerator)\b[^.]*\b(?:credits?|commitments?|committed spend|reserved capacity)\b|\b(?:credits?|commitments?|committed spend|reserved capacity)\b[^.]*\b(?:compute|cloud|GPU)\b/i;
const ENDS = /\b(?:expir\w*|end(?:s|ing)?|run(?:s)? (?:out|until|to|through)|lapse\w*|terminat\w*)\b/i;

/** Compute credits or commitments a document says end inside the hold after closing (or the analysis date). */
export function computeEndings(evidence: readonly PackRuleEvidence[], pages: readonly PackRulePage[]): { date: string; quote: PackRuleQuote }[] {
  const hold = holdWindow(evidence, pages);
  if (!hold) return [];
  return documentSentences(pages).flatMap(({ page, sentence }) => {
    if (!COMPUTE.test(sentence) || !ENDS.test(sentence)) return [];
    const date = dateIn(sentence.slice(sentence.search(ENDS)));
    return date && date >= hold.from && date <= hold.to ? [{ date, quote: quoteOf(page, sentence) }] : [];
  });
}

export const PHARMA_PLATFORM_COMPUTE: PackRule = {
  id: 'pharma-platform-compute',
  version: '1',
  evidenceTypes: [PLATFORM_MODEL, INVOICE_LINE],
  readsDocuments: true,
  detect: ({ evidence, pages }) =>
    pages.length === 0
      ? []
      : computeEndings(evidence, pages).map((entry) => ({
          key: `compute:${entry.date}`,
          domain: 'FINANCIAL' as const,
          title: `Compute credits or commitment end inside the hold (${entry.date})`,
          description: `“${entry.quote.quote}” The platform's compute then runs at list price or a new commitment, inside the hold. Ask for the compute budget after ${entry.date}.`,
          severity: 'MEDIUM' as const,
          confidence: 'HIGH' as const,
          direction: -1 as const,
          pricedRisk: null,
          directionRationale: 'Compute cost steps up when the credits or the committed rate end; a cost line the reviewer prices in the scenarios.',
          evidenceIds: [],
          quotes: [entry.quote],
        })),
};

/** Billing lines of platform partnerships: collaboration fees, and the milestones those deals pay. */
export const PLATFORM_COLLABORATION = /\bplatform (?:collaboration|partnership)\b/i;
export const PLATFORM_MILESTONE = /\bplatform milestone\b/i;

const partnerOf = (name: string) => /^(.+?) — /.exec(name)?.[1] ?? name.replace(/\s*\([^)]*\)\s*$/, '');

const CONCENTRATION = revenueConcentrationRule({
  id: 'pharma-platform-partner-concentration',
  title: 'Platform partnership revenue concentrated in one partner',
  domain: 'COMMERCIAL',
  threshold: PLATFORM_PARTNER_SHARE,
  groupBy: { key: partnerOf, label: (partner) => partner },
  direction: 0,
  directionRationale: 'A partner-renewal sensitivity on the platform line in the scenarios, not a price term.',
  consequence: 'The share is of the platform collaboration revenue in the month, not of all revenue: a renewal with that partner moves most of the platform line.',
});

/** The existing concentration machinery (`revenueConcentrationRule`), over the platform collaboration lines only. */
export const PHARMA_PLATFORM_PARTNER_CONCENTRATION: PackRule = {
  ...CONCENTRATION,
  detect: (context) => CONCENTRATION.detect({ ...context, evidence: context.evidence.filter((row) => row.evidenceType === INVOICE_LINE && PLATFORM_COLLABORATION.test(text(row, 'customer_name'))) }),
};

export const PHARMA_PLATFORM_RULES: readonly PackRule[] = [
  PHARMA_PLATFORM_DATA_RIGHTS,
  PHARMA_PLATFORM_PROVENANCE,
  PHARMA_PLATFORM_VALIDATION,
  PHARMA_PLATFORM_MODEL_LICENCE,
  PHARMA_PLATFORM_KEY_PEOPLE,
  PHARMA_PLATFORM_COMPUTE,
  PHARMA_PLATFORM_PARTNER_CONCENTRATION,
];

// ------------------------------------------------------------------ metrics

/** Platform revenue by year (T-184 pattern): collaboration fees and milestones, from the billing lines that name them. */
export const PLATFORM_DRIVERS: readonly DriverSpec[] = [
  {
    key: 'platform_collaboration',
    label: 'Platform collaboration revenue',
    unit: 'MONEY',
    evidenceType: INVOICE_LINE,
    monthField: 'period_start',
    mode: 'SUM',
    numerator: ['amount'],
    numeratorWhere: { field: 'customer_name', values: ['platform collaboration', 'platform partnership'], contains: true },
    formula: 'Σ billed in the year on the lines naming a platform collaboration or partnership',
  },
  {
    key: 'platform_milestones',
    label: 'Platform milestones received',
    unit: 'MONEY',
    evidenceType: INVOICE_LINE,
    monthField: 'period_start',
    mode: 'SUM',
    numerator: ['amount'],
    numeratorWhere: { field: 'customer_name', values: ['platform milestone'], contains: true },
    formula: 'Σ billed in the year on the lines naming a platform milestone',
  },
];

/**
 * The platform section of the pharma figures (T-199): datasets with clear commercial rights against the rest,
 * models validated in the lab against the rest, the top contributor's share of the code, and platform revenue
 * over the trailing twelve months — the platform's own line, shown beside the pipeline DCF, never blended into it.
 */
export function platformMetrics(evidence: readonly PackRuleEvidence[], pages: readonly PackRulePage[] = []): PackMetric[] {
  const register = platformDatasets(evidence);
  const platform = platformModels(evidence);
  const clear = register.filter((dataset) => dataset.commercialUse === 'YES');
  const checks = validationChecks(evidence, pages);
  const validated = platform.filter((model) => model.labEvidence.length > 0 && model.labTested && model.labTested.gt(0));
  const code = codeConcentration(evidence);
  const lines = evidence.filter((row) => row.evidenceType === INVOICE_LINE && rowMonth(row));
  const latest = lines.map((row) => rowMonth(row) as string).sort().at(-1);
  const trailing = (pattern: RegExp) => {
    if (!latest) return null;
    const [year = 0, month = 0] = latest.split('-').map(Number);
    const first = month === 12 ? `${year}-01` : `${year - 1}-${String(month + 1).padStart(2, '0')}`;
    const own = lines.filter((row) => (rowMonth(row) as string) >= first && pattern.test(text(row, 'customer_name')));
    return own.length ? { rows: own.length, amount: own.reduce((total, row) => total.plus(dec(text(row, 'amount')) ?? 0), new D(0)) } : null;
  };
  const collaboration = trailing(PLATFORM_COLLABORATION);
  const milestones = trailing(PLATFORM_MILESTONE);
  const missing = (what: string, needs: readonly string[]) => ({ value: null, unavailableReason: `Import the ${what}.`, needs });
  const shortfall = checks.filter((check) => check.status === 'CONTRADICTED').length;
  return [
    {
      key: 'platform_datasets_clear',
      label: 'Datasets with clear commercial rights',
      unit: 'COUNT',
      formula: 'Datasets the register marks as allowing commercial use, under a licence that does not bar it',
      sourceCount: register.length,
      ...(register.length ? { value: String(clear.length), note: `${register.length - clear.length} of ${register.length} not clear (barred or unclear)` } : missing('dataset register', ['PHARMA_DATASET_REGISTER'])),
    },
    {
      key: 'platform_datasets_not_clear',
      label: 'Datasets without clear commercial rights',
      unit: 'COUNT',
      formula: 'Datasets whose commercial use is barred or unclear',
      sourceCount: register.length,
      ...(register.length ? { value: String(register.length - clear.length) } : missing('dataset register', ['PHARMA_DATASET_REGISTER'])),
    },
    {
      key: 'platform_models_lab_validated',
      label: 'Models with lab validation',
      unit: 'COUNT',
      formula: 'Models with lab-tested results and assay or experiment ids in the model register',
      sourceCount: platform.length,
      ...(platform.length ? { value: String(validated.length), note: `${platform.length - validated.length} of ${platform.length} without lab evidence; ${shortfall} short of their claim` } : missing('model register', ['PHARMA_MODEL_REGISTER'])),
    },
    {
      key: 'platform_models_not_validated',
      label: 'Models without lab validation',
      unit: 'COUNT',
      formula: 'Models with no lab-tested results or no assay or experiment ids',
      sourceCount: platform.length,
      ...(platform.length ? { value: String(platform.length - validated.length) } : missing('model register', ['PHARMA_MODEL_REGISTER'])),
    },
    {
      key: 'platform_top_contributor_share',
      label: 'Share of the code held by the top contributor',
      unit: 'RATIO',
      formula: 'The largest pseudonymous contributor’s commits ÷ all commits in the connected repositories',
      sourceCount: code?.evidenceIds.length ?? 0,
      ...(code && code.top[0] ? { value: code.top[0].share.toFixed(4) } : { value: null, unavailableReason: 'Connect the code repositories (Sources → Code).', needs: [] }),
    },
    {
      key: 'platform_revenue_ttm',
      label: 'Platform partnership revenue, trailing twelve months',
      unit: 'MONEY',
      formula: 'Billing lines naming a platform collaboration or partnership, twelve months to the latest billed month. The platform’s own line, beside the pipeline DCF and never blended into it.',
      sourceCount: collaboration?.rows ?? 0,
      ...(collaboration ? { value: collaboration.amount.toFixed(2) } : missing('billing export with the platform partnership lines', ['BILLING_INVOICE_LINE'])),
    },
    {
      key: 'platform_milestones_ttm',
      label: 'Platform milestones received, trailing twelve months',
      unit: 'MONEY',
      formula: 'Billing lines naming a platform milestone, twelve months to the latest billed month',
      sourceCount: milestones?.rows ?? 0,
      value: milestones ? milestones.amount.toFixed(2) : latest ? '0.00' : null,
      ...(latest ? {} : { unavailableReason: 'Import the billing export.', needs: ['BILLING_INVOICE_LINE'] }),
    },
  ];
}
