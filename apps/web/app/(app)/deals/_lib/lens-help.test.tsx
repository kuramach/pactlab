import type { PactLensesView } from '@pactlab/contracts';
import { lensHelp, type PackLensDefinition } from '@pactlab/domain';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { i18nFor } from '../../../../lib/i18n';
import { LensFields } from '../../pacts/new/wizard';
import { PactLensesCard } from '../[dealId]/sources/lenses-card';
import { LensDefaultsView } from '../../settings/lenses-card';
import { ActiveLenses } from './active-lenses';
import { LensHelp } from './lens-help';

const LENS: PackLensDefinition = {
  id: 'energy.abs',
  version: 1,
  companyType: 'ENERGY_GENERATION',
  title: 'Securitization exit (ABS)',
  appliesWhen: 'The interests are being sold into a securitization.',
  introduction: 'Tests the securitization’s own stated terms against the evidence.',
  example: 'Your exit is a securitization of the fields rather than a sale.',
  evidenceAsked: 'The note terms and the hedge positions.',
  whenOn: 'Collateral counts producing reserves only.',
  defaultOn: false,
  available: true,
  findingRules: ['energy-abs-test'],
  evidenceTypes: [],
  importTargets: [],
};
const help = lensHelp(LENS);
const t = i18nFor('en');
const view: PactLensesView = {
  companyType: 'ENERGY_GENERATION',
  canOverride: true,
  lenses: [{ lens: help, enabled: true, source: 'PACT_OVERRIDE', defaultEnabled: false, choice: { enabled: true, origin: 'OVERRIDE', reason: 'The exit is now an ABS (synthetic)', setBy: 'u', setByName: 'Dana Lead', setAt: '2026-12-04T10:00:00.000Z' } }],
};
/** The help block as each surface renders it. */
const block = (html: string) => /<div class="flex flex-col gap-2 text-sm" data-lens-help="energy\.abs">[\s\S]*?<\/dl><\/div>/.exec(html)?.[0];

describe('a lens’s help is the registry’s, once (T-218)', () => {
  it('renders every registry field unchanged', () => {
    const html = renderToStaticMarkup(<LensHelp lens={help} words={t.m.lenses} />);
    for (const field of [LENS.introduction, LENS.appliesWhen, LENS.example, LENS.evidenceAsked, LENS.whenOn]) expect(html).toContain(field.replaceAll('’', '’'));
  });

  it('pact settings and pact creation show the identical help block', () => {
    const settings = block(renderToStaticMarkup(<PactLensesCard view={view} dealId="01900000-0000-7000-8000-000000000001" t={t} problem={null} />));
    expect(settings).toBeDefined();
    expect(settings).toBe(block(renderToStaticMarkup(<LensHelp lens={help} words={t.m.lenses} />)));
    const settingsHtml = renderToStaticMarkup(<PactLensesCard view={view} dealId="01900000-0000-7000-8000-000000000001" t={t} problem={null} />);
    expect(settingsHtml).toContain('Dana Lead');
    expect(settingsHtml).toContain('The exit is now an ABS (synthetic)');
    // Pact creation renders the domain registry's own lenses through the same component.
    const creation = renderToStaticMarkup(<LensFields values={{ 'seller.companyType': 'ENERGY_GENERATION', 'lens.energy.abs': 'on' }} set={() => undefined} defaults={{}} words={t.m.lenses} registry={{ [LENS.id]: LENS }} />);
    expect(creation).toContain(t.m.lenses.wizard.keepDefaults);
    expect(block(creation)).toBe(settings);
    // And the organization's defaults.
    const defaults = renderToStaticMarkup(<LensDefaultsView view={{ canEdit: true, items: [{ companyType: 'ENERGY_GENERATION', lenses: [{ lens: help, enabled: false, source: 'PLATFORM_DEFAULT' }] }] }} t={t} failed={false} />);
    expect(block(defaults)).toBe(settings);
    expect(defaults).toContain(t.m.lenses.org.turnOn);
  });

  it('the IC step shows the active selection and an override’s reason', () => {
    const html = renderToStaticMarkup(<ActiveLenses view={view} t={t} />);
    expect(html).toContain(LENS.title);
    expect(html).toContain('The exit is now an ABS (synthetic)');
    expect(renderToStaticMarkup(<ActiveLenses view={{ ...view, lenses: [] }} t={t} />)).toBe('');
  });
});
