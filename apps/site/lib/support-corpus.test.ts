import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderSupportCorpusModule, siteSupportArticles } from './support-corpus';

const GENERATED = fileURLToPath(new URL('../../../packages/ai/src/support/site-corpus.generated.ts', import.meta.url));

describe('the help corpus the chat assistant answers from (T-175)', () => {
  it('is the site’s published content, written out unchanged', () => {
    const expected = renderSupportCorpusModule();
    if (process.env['UPDATE_SUPPORT_CORPUS'] === '1') writeFileSync(GENERATED, expected);
    expect(readFileSync(GENERATED, 'utf8'), 'site content changed: rerun with UPDATE_SUPPORT_CORPUS=1').toBe(expected);
  });

  it('covers the guides, FAQ, how it works, product, pricing and released industry pages, each with its address', () => {
    const articles = siteSupportArticles();
    const kinds = new Set(articles.map((article) => article.kind));
    for (const kind of ['GUIDE', 'FAQ', 'HOW_IT_WORKS', 'PRODUCT', 'PRICING', 'INDUSTRY', 'TRUST']) expect(kinds.has(kind as never), kind).toBe(true);
    expect(new Set(articles.map((article) => article.id)).size).toBe(articles.length);
    for (const article of articles) expect(article.url.startsWith('https://pactlab.ai/'), article.id).toBe(true);
    expect(articles.find((article) => article.id === 'product:valuation')?.url).toBe('https://pactlab.ai/product/valuation/');
  });

  it('answers the canonical questions: each has facts a correct answer must ground in (T-212)', () => {
    const corpus = siteSupportArticles();
    const CANONICAL: readonly { question: string; url: string; facts: readonly RegExp[] }[] = [
      { question: 'What is Rinse?', url: 'https://pactlab.ai/rinse/', facts: [/free desktop app/i, /macOS, Windows and Linux/, /canonical PDF with page anchors/, /pactlab-manifest\.json/] },
      { question: 'Who is Rinse for?', url: 'https://pactlab.ai/rinse/', facts: [/sellers/i, /not a paid seat/, /preparer account/, /prep invite/] },
      { question: 'Is Rinse free?', url: 'https://pactlab.ai/rinse/', facts: [/Does it cost anything\? No\. Downloading and using it is free/] },
      { question: 'Where do I download it?', url: 'https://pactlab.ai/rinse/', facts: [/pactlab\.ai\/rinse/, /SHA-256 checksum/] },
      { question: 'Does Rinse upload my documents to Pactlab?', url: 'https://pactlab.ai/rinse/', facts: [/does not upload your documents to Pactlab/, /Google Drive, OneDrive or Box/, /Pactlab needs no access to your storage/] },
      { question: 'What happens to data I type in by hand?', url: 'https://pactlab.ai/rinse/', facts: [/Hand-sourced/, /never documentary evidence/, /seller claim/, /unverified/] },
      { question: 'How does a rinsed set get into a pact?', url: 'https://pactlab.ai/rinse/', facts: [/connects that folder as a document source/, /injection is always their act/, /never pushes anything into a deal/] },
      { question: 'What does Rinse check?', url: 'https://pactlab.ai/rinse/', facts: [/duplicates/, /OCR/, /expected-document list/, /conversion audit/] },
      { question: 'What does Pactlab cost?', url: 'https://pactlab.ai/pricing/', facts: [/Priced per deal/, /\$5,000/, /guests are free/] },
      { question: 'Is SSO an add-on?', url: 'https://pactlab.ai/pricing/', facts: [/Single sign-on: what does it cost\?/, /once per organization/, /SCIM provisioning included/] },
      { question: 'What is a lens?', url: 'https://pactlab.ai/product/', facts: [/lens is a set of checks/, /deal shape/] },
      { question: 'Can I choose which checks run on my deal?', url: 'https://pactlab.ai/product/', facts: [/Choose at pact creation/, /organization sets defaults/, /off asks for nothing and says nothing/] },
      { question: 'How do findings become deal terms?', url: 'https://pactlab.ai/product/', facts: [/finding/i, /assumption/i, /term/i] },
    ];
    for (const { question, url, facts } of CANONICAL) {
      const grounded = corpus.filter((article) => article.url === url);
      const text = grounded.map((article) => `${article.title}\n${article.text}`).join('\n');
      expect(grounded.length, `${question}: nothing published at ${url} reaches the corpus`).toBeGreaterThan(0);
      for (const fact of facts) expect(text, `${question}: the corpus does not ground ${fact}`).toMatch(fact);
    }
  });

  it('carries the Rinse articles, each citing pactlab.ai/rinse (T-212)', () => {
    const rinse = siteSupportArticles().filter((article) => article.id.startsWith('product:rinse'));
    expect(rinse.length).toBeGreaterThanOrEqual(7);
    for (const article of rinse) expect(article.url).toBe('https://pactlab.ai/rinse/');
  });
});
