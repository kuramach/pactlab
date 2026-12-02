import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { APPEARANCES, ChartSummary, chartEarnsSpace, Fade, isAppearance, MIN_CHART_VALUES, themeAttribute } from './index';

const css = readFileSync(join(__dirname, 'styles.css'), 'utf8');

/** The variables one CSS block sets, by name. */
function variables(block: string): Map<string, string> {
  return new Map([...block.matchAll(/(--color-[a-z0-9-]+):\s*([^;]+);/g)].map((match) => [match[1] ?? '', match[2] ?? '']));
}

function block(after: string): string {
  const start = css.indexOf(after);
  expect(start, after).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('}', start));
}

describe('dark mode (T-213h, review item 28)', () => {
  const chosen = variables(block(":root[data-theme='dark'] {"));
  const device = variables(block(":root:not([data-theme='light']) {"));

  it('the person’s choice and the device’s setting set the same dark tokens', () => {
    expect(chosen.size).toBeGreaterThan(20);
    expect([...device]).toEqual([...chosen]);
    expect(block(":root[data-theme='dark'] {")).toContain('color-scheme: dark');
  });

  it('every surface and text token has a dark value; navy stays a fill', () => {
    for (const token of ['background', 'foreground', 'card', 'card-foreground', 'muted', 'muted-foreground', 'border', 'secondary', 'secondary-foreground', 'mist', 'cloud', 'slate-text', 'indigo-ink', 'destructive', 'destructive-foreground', 'ring']) {
      expect(chosen.has(`--color-${token}`), token).toBe(true);
    }
    expect(chosen.has('--color-navy')).toBe(false);
    expect(chosen.has('--color-primary')).toBe(false);
  });

  it('flips each tint it overrides: a pale fill becomes deep and a deep text colour pale', () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
    };
    for (const [name, value] of chosen) {
      const step = /-(\d+)$/.exec(name)?.[1];
      if (!step || name.startsWith('--color-text')) continue;
      if (Number(step) <= 300) expect(luminance(value), name).toBeLessThan(0.4);
      if (Number(step) >= 700) expect(luminance(value), name).toBeGreaterThan(0.6);
    }
  });

  it('stores a choice only for light or dark', () => {
    expect(APPEARANCES).toEqual(['system', 'light', 'dark']);
    expect(isAppearance('dark')).toBe(true);
    expect(isAppearance('sepia')).toBe(false);
    expect(themeAttribute('dark')).toBe('dark');
    expect(themeAttribute('light')).toBe('light');
    expect(themeAttribute('system')).toBeUndefined();
    expect(themeAttribute(undefined)).toBeUndefined();
  });
});

describe('subtle motion and charts that earn their space (T-213h, review item 27)', () => {
  it('fades in over 150 ms, and reduced motion stops every animation', () => {
    expect(renderToStaticMarkup(<Fade as="span">x</Fade>)).toBe('<span class="pactlab-fade">x</span>');
    expect(css).toMatch(/\.pactlab-fade \{\s*animation: pactlab-fade 150ms ease-out;/);
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation-duration: 0\.01ms !important/);
  });

  it('draws a chart only from three values up', () => {
    expect(MIN_CHART_VALUES).toBe(3);
    expect(chartEarnsSpace(1)).toBe(false);
    expect(chartEarnsSpace(2)).toBe(false);
    expect(chartEarnsSpace(3)).toBe(true);
  });

  it('says fewer values as one line: the figure, then what it counts', () => {
    const html = renderToStaticMarkup(
      <ChartSummary
        label="Findings by severity"
        items={[
          { name: 'Medium', value: '3' },
          { name: 'High', value: '1' },
        ]}
      />,
    );
    expect(html).toContain('aria-label="Findings by severity"');
    expect(html.replace(/<[^>]+>/g, '')).toBe('3Medium·1High');
    expect(html).not.toContain('<svg');
  });
});
