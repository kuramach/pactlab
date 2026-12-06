import { readFileSync } from 'node:fs';
import { PUBLIC_AI_JOBS } from '@pactlab/contracts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AiRoutingPage } from '../views/ai-routing';
import { AI_ROUTING, AI_ROUTING_PATH, aiRoutingSummary, aiRoutingWords, JOB_FLOWS, routedJobs } from './ai-routing';
import { deriveAiRouting } from './ai-routing-source';
import stored from './ai-routing.json';
import { site } from './i18n/catalog';
import { isLocalizedPath, LOCALES } from './i18n/locales';
import { llmsText, SITE_ROUTES } from './seo';

const html = (locale: (typeof LOCALES)[number]) => renderToStaticMarkup(createElement(AiRoutingPage, { locale }));
const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('How Pactlab routes AI (T-214k)', () => {
  it('is built from the routing registry and the scorecard’s date, never out of step with them', () => {
    // scripts/ai-routing.ts writes it on every build; run `pnpm --filter @pactlab/site ai-routing` after the monthly refresh.
    expect(stored).toEqual(deriveAiRouting());
    expect(AI_ROUTING.scorecardDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('lists only the jobs the registry has, and words for every one', () => {
    const registry = new Set(AI_ROUTING.jobs.map((job) => job.id));
    for (const id of routedJobs()) expect(registry.has(id)).toBe(true);
    expect(routedJobs().sort()).toEqual([...registry].sort());
    expect(Object.keys(JOB_FLOWS).sort()).toEqual([...PUBLIC_AI_JOBS].sort());
    for (const locale of LOCALES) expect(Object.keys(site(locale).ui.aiPage.jobs).sort()).toEqual([...PUBLIC_AI_JOBS].sort());
    // A job the registry dropped is not drawn.
    const fewer = { ...AI_ROUTING, jobs: AI_ROUTING.jobs.filter((job) => job.id !== 'quick_tasks') };
    expect(routedJobs(fewer)).not.toContain('quick_tasks');
  });

  it('renders every language: the diagram, the four steps, the boards, the review date and the questions', () => {
    for (const locale of LOCALES) {
      const page = html(locale);
      const words = site(locale).ui.aiPage;
      for (const id of routedJobs()) expect(page, `${locale} ${id}`).toContain(words.jobs[id].title.replace(/’/g, '&#x27;').replace(/'/g, '&#x27;').split('&#x27;')[0]);
      for (const step of words.earnSteps) expect(page).toContain(step.title);
      for (const board of AI_ROUTING.boards) expect(page).toContain(board.url);
      expect(page).toContain(aiRoutingWords(locale).reviewed.slice(0, 8));
      expect(page).toContain('"@type":"FAQPage"');
      expect(page.match(/<details/g)).toHaveLength(words.questions.length);
    }
    expect(html('en')).toContain('Latest review: December 2, 2026.');
  });

  it('states where models run only as the registry says, and names families only as "current models include"', () => {
    const words = aiRoutingWords('en');
    expect(words.data.map((item) => item.label)).toContain('Claude runs in our AWS account through Amazon Bedrock, and every job can fall back to it.');
    expect(words.families).toBe('Current models include Claude, GPT, and Gemini.');
    const anthropic = aiRoutingWords('en', { ...AI_ROUTING, claudeRunsOn: 'ANTHROPIC_API', usDataResidency: false, otherProviders: [] });
    expect(anthropic.data.map((item) => item.label).join(' ')).not.toMatch(/Bedrock|stay in the US|OpenAI/);
  });

  it('makes no benchmark figure, score, rank or vendor comparison, in any language', () => {
    for (const locale of LOCALES) {
      const text = JSON.stringify(site(locale).ui.aiPage) + html(locale).replace(/<[^>]+>/g, ' ');
      expect(text, locale).not.toMatch(/\d+(?:[.,]\d+)?\s?%|\bscored\b|\branked\b|\bbetter than\b|\boutperform|\bbeats?\b|#\d|\btop-ranked\b/i);
      expect(text, locale).not.toMatch(/claude-|gpt-\d|gemini-\d|anthropic\.|us\.anthropic|\$\d/i);
    }
  });

  it('is a page in every language, in the sitemap and llms.txt', () => {
    expect(SITE_ROUTES).toContain(AI_ROUTING_PATH);
    expect(isLocalizedPath(AI_ROUTING_PATH)).toBe(true);
    expect(llmsText()).toContain('[How Pactlab routes AI](https://pactlab.ai/product/ai/)');
    expect(aiRoutingSummary()).toContain('every one has a fallback model');
    expect(aiRoutingSummary()).not.toMatch(/\d+\s?%/);
  });

  it('is linked from Home, Product, Security, the comparison pages, the footer and the Product menu', () => {
    for (const file of ['../views/home.tsx', '../views/product.tsx', '../views/security.tsx', '../views/compare.tsx', '../components/site-footer.tsx', '../views/chrome.tsx']) {
      expect(source(file), file).toContain("'/product/ai'");
    }
  });
});
