import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { siteConfig } from './config';
import * as content from './content';
import { ICONS } from './icons';
import { INDUSTRY_STORIES, isPublishedHref, PUBLISHED_INDUSTRIES, WRITTEN_INDUSTRIES } from './industry-stories';

/** English routes; /de, /fr and /ja mirror the translated ones under app/[locale] (T-171). */
const APP = join(dirname(fileURLToPath(import.meta.url)), '../app/(en)');
const copy = JSON.stringify({ ...content, BANNED_WORDS: [] }).toLowerCase();

/** Static route for an href, e.g. /industries/fintech -> app/industries/[slug]/page.tsx. */
function routeExists(href: string): boolean {
  if (href === '/') return existsSync(join(APP, 'page.tsx'));
  const parts = href.split('/').filter(Boolean);
  const direct = join(APP, ...parts, 'page.tsx');
  const dynamic = join(APP, ...parts.slice(0, -1), '[slug]', 'page.tsx');
  return existsSync(direct) || existsSync(dynamic);
}

describe('brand voice', () => {
  it('uses the chosen tagline and descriptor', () => {
    expect(content.TAGLINE).toBe('AI rigor. Human judgment.');
    expect(content.DESCRIPTOR).toBe('The deal platform for private equity and corporate development');
  });

  it('says who it is for and that it runs the whole deal, first, wherever it is positioned (T-120)', () => {
    for (const copy of [content.HOME.eyebrow, content.HERO.eyebrow, content.POSITIONING]) {
      expect(copy.toLowerCase()).toContain('private equity');
      expect(copy.toLowerCase()).toContain('corporate development');
    }
    for (const copy of [content.HOME.body, content.HERO.body]) {
      expect(copy.startsWith(content.POSITIONING)).toBe(true);
      for (const stage of ['diligence', 'valuation', 'terms', 'closing']) expect(copy).toContain(stage);
    }
    expect(JSON.stringify([content.HOME, content.HERO])).not.toMatch(/software and saas acquisitions/i);
  });

  it('never uses banned pitch-deck words', () => {
    for (const word of content.BANNED_WORDS) expect(copy).not.toContain(word);
  });

  it('makes no claims the product cannot back', () => {
    for (const claim of ['trusted by', 'our customers', '% faster', 'guarantee', 'certified', 'soc 2', 'iso 27001']) {
      expect(copy).not.toContain(claim);
    }
  });
});

describe('industries', () => {
  it('presents every pack as available, numbered in spec order', () => {
    expect(content.INDUSTRIES.filter((industry) => industry.status !== 'AVAILABLE')).toEqual([]);
    const packs = content.INDUSTRIES.filter((industry) => industry.pack !== null);
    expect(packs.map((industry) => industry.slug)).toEqual([
      'fintech',
      'healthcare',
      'telecom-media',
      'professional-services',
      'pharma-biotech',
      'ecommerce-dtc',
      'multifamily',
      'commercial-property',
      'hotels',
      'small-clinics',
      'hospitals',
      'venture-raise',
      'multifamily-syndication',
      'music-rights',
      'energy-generation',
      'startup-spv',
      'law-firm',
    ]);
    expect(packs.map((industry) => industry.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
  });

  it('gives every industry a full value story', () => {
    for (const industry of content.INDUSTRIES) {
      expect(industry.questions.length).toBeGreaterThanOrEqual(3);
      expect(industry.transfers.length).toBeGreaterThanOrEqual(2);
      if (industry.pack) expect(industry.adds.length).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('pack registry', () => {
  it('defines all seventeen packs with evidence, finding types and valuation notes', () => {
    const packs = content.INDUSTRIES.filter((industry) => industry.pack !== null);
    expect(packs).toHaveLength(17);
    for (const industry of packs) {
      expect(industry.pack, industry.slug).not.toBeNull();
      expect(industry.pack!.evidence.length, industry.slug).toBeGreaterThan(0);
      expect(industry.pack!.findings.length, industry.slug).toBeGreaterThan(0);
      expect(industry.pack!.valuation.length, industry.slug).toBeGreaterThan(0);
      for (const entry of [...industry.pack!.evidence, ...industry.pack!.findings, ...industry.pack!.valuation]) expect(entry.trim()).not.toBe('');
    }
    expect(content.INDUSTRIES.find((industry) => industry.slug === 'software-saas')!.pack).toBeNull();
  });

  it('groups the real-estate cluster and the healthcare extensions (ADR 0008)', () => {
    const cluster = (name: string) => content.INDUSTRIES.filter((industry) => industry.pack?.cluster === name).map((industry) => industry.slug);
    expect(cluster('real-estate')).toEqual(['multifamily', 'commercial-property', 'hotels', 'multifamily-syndication']);
    expect(cluster('healthcare')).toEqual(['healthcare', 'small-clinics', 'hospitals']);
  });

  it('records upside as confirmed value, never a price increase', () => {
    expect(JSON.stringify(content.INDUSTRIES).toLowerCase()).not.toMatch(/raises? the price|increases? the price/);
    const multifamily = content.INDUSTRIES.find((industry) => industry.slug === 'multifamily')!;
    expect(multifamily.pack!.valuation.join(' ')).toContain('never a price increase');
  });
});

describe('navigation', () => {
  it('every nav, module and industry link has a page', () => {
    const hrefs = [
      '/',
      ...content.NAV.map((item) => item.href),
      ...content.MODULES.map((module) => `/product/${module.slug}`),
      ...PUBLISHED_INDUSTRIES.map((industry) => `/industries/${industry.slug}`),
    ];
    for (const href of hrefs) expect(routeExists(href), href).toBe(true);
  });

  it('slugs are unique', () => {
    for (const list of [content.MODULES, content.INDUSTRIES]) {
      const slugs = list.map((entry) => entry.slug);
      expect(new Set(slugs).size).toBe(slugs.length);
    }
  });

  it('every icon used is registered', () => {
    const used = JSON.stringify(content).match(/"icon":"(\w+)"/g) ?? [];
    for (const match of used) expect(Object.keys(ICONS)).toContain(match.slice(8, -1));
  });

  it('every module and industry has its own mark', () => {
    for (const list of [content.MODULES, content.INDUSTRIES]) {
      const marks = list.map((entry) => entry.icon);
      for (const mark of marks) expect(ICONS[mark]).toBeDefined();
      expect(new Set(marks).size).toBe(marks.length);
    }
  });
});

describe('siteConfig', () => {
  it('hides calls to action that are not configured', () => {
    expect(siteConfig({})).toEqual({ loginUrl: null, signUpUrl: null, contactHref: null, demoRequestUrl: null, demoAvailable: false, indexed: true, assistantUrl: null, analyticsToken: null, resellerApplyUrl: null, marketingPages: false, guideRequestUrl: null });
    expect(siteConfig({ NEXT_PUBLIC_APP_URL: ' ', NEXT_PUBLIC_CONTACT_EMAIL: '' })).toEqual({ loginUrl: null, signUpUrl: null, contactHref: null, demoRequestUrl: null, demoAvailable: false, indexed: true, assistantUrl: null, analyticsToken: null, resellerApplyUrl: null, marketingPages: false, guideRequestUrl: null });
  });

  it('builds sign-in and mailto links when configured', () => {
    expect(siteConfig({ NEXT_PUBLIC_APP_URL: 'https://app.example.test', NEXT_PUBLIC_CONTACT_EMAIL: 'pilots@example.test' })).toEqual({
      loginUrl: 'https://app.example.test/login',
      signUpUrl: 'https://app.example.test/signup',
      contactHref: 'mailto:pilots@example.test?subject=Pactlab%20pilot',
      demoRequestUrl: 'https://app.example.test/demo/request',
      demoAvailable: true,
      indexed: true,
      assistantUrl: 'https://app.example.test/assistant',
      analyticsToken: null,
      resellerApplyUrl: 'https://app.example.test/partners/apply',
      marketingPages: false,
      guideRequestUrl: null,
    });
  });

  it('opens the Book a demo page with the app address or a contact address, and posts the form to the app (T-214g)', () => {
    expect(siteConfig({ NEXT_PUBLIC_CONTACT_EMAIL: 'pilots@example.test' })).toMatchObject({ demoAvailable: true, demoRequestUrl: null });
    expect(siteConfig({ NEXT_PUBLIC_APP_URL: 'https://app.example.test' })).toMatchObject({ demoAvailable: true, demoRequestUrl: 'https://app.example.test/demo/request' });
  });

  it('keeps the audience pages unpublished and the guide form closed until each switch is on (T-088)', () => {
    expect(siteConfig({ SITE_MARKETING_PAGES: 'on' }).marketingPages).toBe(true);
    expect(siteConfig({ MARKETING_ENABLED: 'on' }).guideRequestUrl).toBeNull();
    expect(siteConfig({ NEXT_PUBLIC_APP_URL: 'https://app.example.test', MARKETING_ENABLED: 'on' }).guideRequestUrl).toBe('https://app.example.test/guides/request');
    expect(() => siteConfig({ SITE_MARKETING_PAGES: 'yes' })).toThrow();
  });

  it('turns on Cloudflare Web Analytics only with a well-formed token (T-085)', () => {
    expect(siteConfig({ NEXT_PUBLIC_CF_BEACON_TOKEN: '0123456789abcdef0123456789abcdef' }).analyticsToken).toBe('0123456789abcdef0123456789abcdef');
    expect(siteConfig({ NEXT_PUBLIC_CF_BEACON_TOKEN: ' ' }).analyticsToken).toBeNull();
    // Written into an HTML attribute as JSON: anything but letters and digits is refused at build time.
    expect(() => siteConfig({ NEXT_PUBLIC_CF_BEACON_TOKEN: 'abc"}<script>0123456789' })).toThrow();
  });

  it('closes an environment copy of the site to search engines; production stays open', async () => {
    expect(siteConfig({ NEXT_PUBLIC_SITE_INDEXING: 'none' }).indexed).toBe(false);
    expect(siteConfig({ NEXT_PUBLIC_SITE_INDEXING: 'public' }).indexed).toBe(true);
    expect(() => siteConfig({ NEXT_PUBLIC_SITE_INDEXING: 'sometimes' })).toThrow();
    const { default: robots } = await import('../app/robots');
    const previous = process.env['NEXT_PUBLIC_SITE_INDEXING'];
    try {
      process.env['NEXT_PUBLIC_SITE_INDEXING'] = 'none';
      expect(robots()).toEqual({ rules: [{ userAgent: '*', disallow: '/' }] });
      delete process.env['NEXT_PUBLIC_SITE_INDEXING'];
      expect(JSON.stringify(robots())).toContain('"allow":"/"');
    } finally {
      if (previous === undefined) delete process.env['NEXT_PUBLIC_SITE_INDEXING'];
      else process.env['NEXT_PUBLIC_SITE_INDEXING'] = previous;
    }
  });

  it('rejects malformed values instead of shipping them', () => {
    expect(() => siteConfig({ NEXT_PUBLIC_CONTACT_EMAIL: 'not-an-email' })).toThrow();
  });
});

describe('industry stories', () => {
  it('every pack has a written page, and every story belongs to a listed industry', () => {
    expect(WRITTEN_INDUSTRIES.map((industry) => industry.slug)).toEqual(content.INDUSTRIES.map((industry) => industry.slug));
    expect(WRITTEN_INDUSTRIES).toHaveLength(18);
    for (const slug of Object.keys(INDUSTRY_STORIES)) {
      expect(content.INDUSTRIES.map((industry) => industry.slug), slug).toContain(slug);
      expect(routeExists(`/industries/${slug}`), slug).toBe(true);
    }
  });

  it('publishes only the released packs: Software & SaaS, Multifamily and Venture Raise (Kumar, 2026-11-01 and 2026-11-09)', () => {
    expect(PUBLISHED_INDUSTRIES.map((industry) => industry.slug)).toEqual(['software-saas', 'fintech', 'healthcare', 'telecom-media', 'professional-services', 'pharma-biotech', 'ecommerce-dtc', 'multifamily', 'commercial-property', 'hotels', 'small-clinics', 'hospitals', 'venture-raise', 'music-rights', 'energy-generation', 'startup-spv']);
    expect(isPublishedHref('/industries/fintech')).toBe(true);
    expect(isPublishedHref('/industries/healthcare')).toBe(true);
    expect(isPublishedHref('/industries/small-clinics')).toBe(true);
    expect(isPublishedHref('/industries/pharma-biotech')).toBe(true);
    expect(isPublishedHref('/industries/ecommerce-dtc')).toBe(true);
    expect(isPublishedHref('/industries/professional-services')).toBe(true);
    expect(isPublishedHref('/industries/telecom-media')).toBe(true);
    expect(isPublishedHref('/industries/hospitals')).toBe(true);
    expect(isPublishedHref('/industries/commercial-property')).toBe(true);
    expect(isPublishedHref('/industries/hotels')).toBe(true);
    expect(isPublishedHref('/industries/multifamily')).toBe(true);
    expect(isPublishedHref('/product')).toBe(true);
  });

  it('previews every written pack in an environment copy of the site (dev, qa)', async () => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_PACK_PREVIEW', 'true');
    try {
      const preview = await import('./industry-stories');
      expect(preview.PUBLISHED_INDUSTRIES).toHaveLength(18);
      // The law firm pack (T-209) is written and previewed, not released.
      expect(preview.PUBLISHED_INDUSTRIES.map((industry) => industry.slug)).toContain('law-firm');
      const answers = await import('./answers');
      expect(answers.FAQS.map((page) => page.slug)).toContain('founders');
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it('every published industry has a full marketing story and an illustration', () => {
    const publicDir = join(dirname(fileURLToPath(import.meta.url)), '../public/illustrations');
    for (const industry of PUBLISHED_INDUSTRIES) {
      const story = INDUSTRY_STORIES[industry.slug];
      expect(story, industry.slug).toBeDefined();
      expect(story!.pains.length).toBeGreaterThanOrEqual(3);
      expect(story!.walkthrough.length).toBeGreaterThanOrEqual(4);
      expect(story!.findings.length).toBeGreaterThanOrEqual(2);
      expect(story!.deliverables.length).toBeGreaterThanOrEqual(3);
      expect(story!.faq.length).toBeGreaterThanOrEqual(1);
      expect(existsSync(join(publicDir, `${industry.slug}.svg`)), `${industry.slug}.svg`).toBe(true);
      // Walkthrough steps are steps of the real decision loop.
      for (const entry of story!.walkthrough) expect(content.FLOW.map((step) => step.step)).toContain(entry.step);
    }
  });

  it('keeps the same voice rules and reads as available', () => {
    const copy = JSON.stringify(INDUSTRY_STORIES).toLowerCase();
    for (const word of content.BANNED_WORDS) expect(copy).not.toContain(word);
    for (const claim of ['trusted by', 'our customers', '% faster', 'guarantee', 'certified']) expect(copy).not.toContain(claim);
    for (const phrase of ['planned', 'not built', 'coming soon', 'would be', 'design partner']) expect(copy).not.toContain(phrase);
    for (const industry of PUBLISHED_INDUSTRIES) expect(INDUSTRY_STORIES[industry.slug]!.faq.length, industry.slug).toBeGreaterThanOrEqual(3);
  });
});

describe('pacts carousel (T-086)', () => {
  const publicDir = join(APP, '../../public');

  it('shows 17 pacts in order: the core deal first, every pack, the founder side last', () => {
    expect(content.PACT_CARDS.map((card) => card.id)).toEqual([
      'technology',
      ...content.INDUSTRIES.filter((industry) => industry.pack !== null && industry.slug !== 'venture-raise').map((industry) => industry.slug),
      'venture-raise',
    ]);
  });

  it('links every shown card to a page that renders, with an existing illustration', () => {
    for (const card of content.PACT_CARDS.filter((pact) => isPublishedHref(pact.href))) {
      expect(routeExists(card.href), card.href).toBe(true);
      // Industry pages render only for published stories; anything else would 404.
      const slug = /^\/industries\/(.+)$/.exec(card.href)?.[1];
      if (slug) expect(PUBLISHED_INDUSTRIES.map((industry) => industry.slug), card.href).toContain(slug);
      expect(existsSync(join(publicDir, card.image.replace(/^\/illustrations\//, 'illustrations/'))), card.image).toBe(true);
      expect(card.line.length, card.id).toBeLessThanOrEqual(90);
    }
  });

  it('shows every published industry with its editorial illustration (T-143)', () => {
    for (const industry of PUBLISHED_INDUSTRIES) {
      expect(content.industryArt(industry.slug)).toBe(`/illustrations/${industry.slug}.webp`);
      expect(existsSync(join(publicDir, `illustrations/${industry.slug}.webp`)), industry.slug).toBe(true);
    }
  });

  it('gives every shown pact a full slide in the top slider', () => {
    for (const card of content.PACT_CARDS.filter((pact) => isPublishedHref(pact.href))) {
      const slide = content.pactSlide(card);
      expect(slide.link.href).toBe(card.href);
      expect(slide.image).toBe(card.image);
      expect(slide.points.length, card.id).toBeGreaterThanOrEqual(3);
      expect(content.CAROUSEL.map((message) => message.id)).not.toContain(slide.id);
      expect(slide.group).toBe('pact');
    }
  });

  it('features at most three published pacts, all with written slide copy', () => {
    expect(content.FEATURED_PACTS.length).toBeGreaterThan(0);
    for (const id of content.FEATURED_PACTS) expect(content.PACT_CARDS.map((card) => card.id)).toContain(id);
    const shown = content.FEATURED_PACTS.filter((id) => isPublishedHref(content.PACT_CARDS.find((card) => card.id === id)!.href));
    expect(shown.length).toBeGreaterThan(0);
    expect(content.MAX_FEATURED_PACTS).toBe(3);
    expect(routeExists('/industries')).toBe(true);
  });

  it('alternates platform and pact slides in the top slider, keeping every slide once', () => {
    const pacts = content.PACT_CARDS.filter((pact) => isPublishedHref(pact.href)).map(content.pactSlide);
    const slides = content.heroSlides(pacts);
    expect(slides).toHaveLength(content.CAROUSEL.length + pacts.length);
    expect(slides[0]?.group).toBe('platform');
    if (pacts.length > 0) expect(slides[1]?.group).toBe('pact');
    expect(slides.filter((slide) => slide.group === 'platform').map((slide) => slide.id)).toEqual(content.CAROUSEL.map((slide) => slide.id));
    for (const slide of slides) expect(slide.short.length, slide.id).toBeLessThanOrEqual(14);
  });
});

describe('new features and pricing (2026-11-09)', () => {
  it('presents close, reports and the AI assistant as product modules', () => {
    expect(content.MODULES.map((module) => module.slug)).toEqual(['revenue', 'technology', 'delivery', 'documents', 'findings', 'valuation', 'close', 'reports', 'assistant']);
    expect(content.CAROUSEL.map((slide) => slide.id)).toContain('assistant');
    expect(existsSync(join(APP, '../../public/illustrations/slide-assistant.svg'))).toBe(true);
    expect(content.TRUST.items.map((item) => item.title)).toContain('Passkeys');
  });

  it('shows the price book (ADR 0025, T-177 addendum), with Firm and Enterprise on request', () => {
    // The committed books are the seeded ones: one deal from the US book's $5,000 fixed fee (T-214 item 5).
    expect(content.PLANS.map((plan) => [plan.name, plan.price])).toEqual([
      ['One deal', '$5,000'],
      ['Team', '$1,500'],
      ['Venture Raise', '$99'],
      ['Firm and Enterprise', null],
    ]);
    expect(content.PLANS.find((plan) => plan.id === 'team')!.cadence).toContain('$18,000');
    expect(content.NAV.map((item) => item.href)).toContain('/pricing');
    expect(routeExists('/pricing')).toBe(true);
  });
});

describe('try it with synthetic data (2026-11-13)', async () => {
  const { TRY_PACKS, trySteps } = await import('./try');
  it('offers every published pack, with its data room and one extract per import target, at the pinned demo data', () => {
    expect(TRY_PACKS.map((pack) => pack.slug)).toEqual(PUBLISHED_INDUSTRIES.map((industry) => industry.slug));
    for (const pack of TRY_PACKS) {
      expect(pack.dataRoomUrl).toMatch(new RegExp(`^https://raw\\.githubusercontent\\.com/kuramach/pactlab-demo-data/[0-9a-f]{40}/${pack.slug}/USD/dataroom\\.zip$`));
      expect(pack.extracts.length, pack.slug).toBeGreaterThan(0);
      expect(trySteps(pack).length).toBeGreaterThanOrEqual(6);
      expect(routeExists(`/try/${pack.slug}`) || existsSync(join(APP, 'try', '[slug]', 'page.tsx'))).toBe(true);
    }
    expect(content.NAV.map((item) => item.href)).toContain('/try');
  });
});

describe('best-of-breed model routing (T-133)', () => {
  it('uses Kumar’s pinned copy, verbatim', () => {
    expect(content.MODEL_ROUTING.eyebrow).toBe('Best-of-breed AI');
    expect(content.MODEL_ROUTING.title).toBe('The right model for every document. You never have to choose.');
    expect(content.MODEL_ROUTING.providers).toBe('Frontier models from Anthropic, OpenAI and Google — routed per job, swapped as the frontier moves.');
    expect(content.MODEL_ROUTING.items.map((item) => item.title)).toEqual(['Deep review', 'Consistency checks', 'Extraction at scale']);
    expect(content.MODEL_ROUTING.howItWorks.title).toBe('No model shopping');
    expect(content.MODEL_ROUTING.body).toContain('You don’t pick models, write prompts, or triage documents. Pactlab does — and every finding still arrives with its citation, ready for your review.');
  });

  it('makes no benchmark, accuracy or speed claims, and no customer names', () => {
    const text = JSON.stringify(content.MODEL_ROUTING);
    expect(text).not.toMatch(/\d/);
    expect(text).not.toMatch(/accura|faster|benchmark|percent|customer/i);
    for (const word of content.BANNED_WORDS) expect(text.toLowerCase()).not.toContain(word);
  });
});

describe('privacy policy and terms (Google verification needs both public)', () => {
  it('are published pages, linked from every page’s footer, with the legal entity and contact', async () => {
    const { PRIVACY, TERMS, LEGAL_ENTITY, LEGAL_CONTACT } = await import('./legal');
    expect(existsSync(join(APP, 'privacy/page.tsx'))).toBe(true);
    expect(existsSync(join(APP, 'terms/page.tsx'))).toBe(true);
    expect(LEGAL_ENTITY).toBe('Pactlab LLC');
    const privacy = JSON.stringify(PRIVACY);
    // Google's Limited Use disclosure, verbatim, and the read-only Drive scope.
    expect(privacy).toContain('Pactlab’s use and transfer of information received from Google APIs to any other app will adhere to the Google API Services User Data Policy, including the Limited Use requirements.');
    expect(privacy).toContain('drive.file');
    expect(privacy).not.toContain('drive.readonly');
    expect(privacy).toContain(LEGAL_CONTACT);
    expect(JSON.stringify(TERMS)).toContain('State of Texas');
  });
});
