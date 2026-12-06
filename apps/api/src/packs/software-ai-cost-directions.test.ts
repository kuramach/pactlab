import { SOFTWARE_AI_COST_RULES, type PackRuleEvidence } from '@pactlab/calculations';
import { defaultDirectionFor, SOFTWARE_AI_COST_EVIDENCE_TYPE } from '@pactlab/connectors';
import { describe, expect, it } from 'vitest';

/**
 * The AI inference-cost lens (T-220): every outcome of its rules proposes the direction VALUATION_DIRECTION_MAP
 * gives its signal, over spend that drafts each outcome at least once (over plan, unprotected, protected, no contract).
 */
const signalOf = (rule: string, key: string): string => {
  if (rule === 'saas-ai-over-plan') return 'ai-spend-over-plan';
  if (key.endsWith(':protected')) return 'ai-provider-protected';
  return key.endsWith(':no-contract') ? 'ai-provider-contract-missing' : 'ai-provider-unprotected';
};

const row = (id: string, evidenceType: string, canonical: Record<string, string | null>): PackRuleEvidence => ({ id, evidenceType, sourceRecordId: id, canonical });
const cost = (provider: string, spend: string, plan: string) => row(`c-${provider}`, SOFTWARE_AI_COST_EVIDENCE_TYPE, { line_id: provider, provider, period: '2026-06-01', currency: 'USD', spend, plan_spend: plan });
const terms = (provider: string, protection: string) => row(`t-${provider}`, 'software.ai_provider_terms', { term_id: provider, provider, price_protection: protection });

describe('software AI inference-cost lens directions (T-220)', () => {
  it('every outcome proposes its signal’s direction', () => {
    const outcomes = [
      [cost('A', '900', '500'), cost('B', '100', '100')],
      [cost('A', '900', '900'), cost('B', '100', '100'), terms('B', 'fixed')],
      [cost('A', '900', '900'), cost('B', '100', '100'), terms('A', 'fixed')],
    ];
    const proposals = outcomes.flatMap((evidence) => SOFTWARE_AI_COST_RULES.flatMap((rule) => rule.detect({ evidence, pages: [] }).map((proposal) => ({ rule: rule.id, ...proposal }))));
    proposals.push(...SOFTWARE_AI_COST_RULES.flatMap((rule) => rule.detect({ evidence: [cost('A', '900', '900'), cost('B', '100', '100')], pages: [] }).map((proposal) => ({ rule: rule.id, ...proposal }))));
    expect([...new Set(proposals.map((proposal) => signalOf(proposal.rule, proposal.key)))].sort()).toEqual(['ai-provider-contract-missing', 'ai-provider-protected', 'ai-provider-unprotected', 'ai-spend-over-plan']);
    for (const proposal of proposals) expect(defaultDirectionFor(SOFTWARE_AI_COST_EVIDENCE_TYPE, signalOf(proposal.rule, proposal.key)), `${proposal.rule} ${proposal.key}`).toBe(proposal.direction);
  });
});
