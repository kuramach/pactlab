import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChatMark, chatMarkFacing, AiBadge, AiMark, AppShell, Badge, Breadcrumbs, Button, cn, ConfirmButton, EmptyState, FileDrop, Glossed, HumanBadge, HumanMark, SideNav, StageTrack, StepPanel, TabNav, Term } from './index';

describe('ui', () => {
  it('chat icon: one drawing, mirrored by placement (T-186)', () => {
    expect(chatMarkFacing('right')).toBe('left');
    expect(chatMarkFacing('left')).toBe('right');
    const onRight = renderToStaticMarkup(<ChatMark placement="right" />);
    const onLeft = renderToStaticMarkup(<ChatMark placement="left" />);
    expect(onRight).toContain('data-facing="left"');
    expect(onRight).toContain('scale(-1 1)');
    expect(onLeft).toContain('data-facing="right"');
    expect(onLeft).not.toContain('scale(-1 1)');
    // Decorative unless titled; the compact drawing drops the brow and highlight, and no raster ships.
    expect(onLeft).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(<ChatMark placement="left" title="Help" />)).toContain('aria-label="Help"');
    expect(renderToStaticMarkup(<ChatMark placement="left" compact />).length).toBeLessThan(onLeft.length);
    expect(onLeft).not.toMatch(/<img|webp|png/);
  });

  it('merges conflicting Tailwind classes', () => {
    expect(cn('px-2', 'px-4', undefined, { hidden: false })).toBe('px-4');
  });

  it('shows an empty-state mark only when an icon is given', () => {
    const plain = renderToStaticMarkup(<EmptyState title="None" description="d" />);
    const marked = renderToStaticMarkup(<EmptyState title="None" description="d" icon={<svg />} />);
    expect(plain).not.toContain('data-mark');
    expect(marked).toContain('<span aria-hidden="true" data-mark=""');
  });

  it('upload control: an obvious "Choose file" zone around a real, required file input', () => {
    const html = renderToStaticMarkup(<FileDrop name="file" accept=".csv,text/csv" required formats={['CSV']} hint="UTF-8, up to 10 MB" />);
    const input = html.match(/<input[^>]*>/)?.[0] ?? '';
    for (const attribute of ['type="file"', 'name="file"', 'accept=".csv,text/csv"', 'required=""']) expect(input).toContain(attribute);
    expect(html).toContain('Choose file');
    expect(html).toContain('drag and drop');
    expect(html).toContain('CSV');
  });

  it('upload control: several files, a smaller zone and an accessible name for a picker without a visible label (T-213b)', () => {
    const html = renderToStaticMarkup(<FileDrop name="images" accept="image/png" multiple compact label="Add pictures" />);
    const input = html.match(/<input[^>]*>/)?.[0] ?? '';
    for (const attribute of ['multiple=""', 'aria-label="Add pictures"', 'name="images"']) expect(input).toContain(attribute);
    expect(html).toContain('Choose files');
    expect(html).toContain('py-4');
  });

  it('an irreversible action asks first: one click opens the question, nothing submits (T-213b)', () => {
    const html = renderToStaticMarkup(<ConfirmButton label="Pass on this pact" prompt="Pass on this pact?" confirm="Pass" cancel="Cancel" />);
    expect(html).toContain('Pass on this pact');
    expect(html).toContain('type="button"');
    expect(html).not.toContain('type="submit"');
    expect(html).not.toContain('Pass on this pact?');
  });

  it('marks what AI drafted and what a person decided, accessibly and distinctly', () => {
    const ai = renderToStaticMarkup(<AiMark />);
    const human = renderToStaticMarkup(<HumanMark />);
    expect(ai).toContain('aria-label="AI"');
    expect(ai).toContain('data-mark="ai"');
    expect(human).toContain('aria-label="A person decided"');
    expect(renderToStaticMarkup(<AiBadge>AI draft</AiBadge>)).toContain('AI draft');
    expect(renderToStaticMarkup(<HumanBadge>Accepted</HumanBadge>)).toContain('data-mark="human"');
  });

  it('draws link-style buttons without a box at any size', () => {
    const html = renderToStaticMarkup(<Button variant="link" size="sm">Remove</Button>);
    expect(html).toContain('h-auto');
    expect(html).not.toContain('h-8');
  });

  it('has a square icon size', () => {
    expect(renderToStaticMarkup(<Button size="icon" aria-label="Close">x</Button>)).toContain('w-8');
  });

  it('renders buttons with an explicit type', () => {
    expect(renderToStaticMarkup(<Button>Go</Button>)).toContain('type="button"');
  });

  it('distinguishes provenance badges', () => {
    const draft = renderToStaticMarkup(<Badge variant="draft">Model draft</Badge>);
    const reviewed = renderToStaticMarkup(<Badge variant="reviewed">Reviewed</Badge>);
    expect(draft).not.toEqual(reviewed.replace('Reviewed', 'Model draft'));
  });

  it('shows the non-production banner only when labelled', () => {
    const frame = { sidebar: <nav>side</nav>, topbar: <div>top</div> };
    expect(renderToStaticMarkup(<AppShell {...frame} environmentLabel="local">x</AppShell>)).toContain(
      'Non-production environment: local',
    );
    expect(renderToStaticMarkup(<AppShell {...frame}>x</AppShell>)).not.toContain('Non-production');
  });

  it('links every breadcrumb but the current page', () => {
    const html = renderToStaticMarkup(
      <Breadcrumbs items={[{ href: '/', label: 'Home' }, { href: '/deals', label: 'My deals' }, { label: 'Project X' }]} />,
    );
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/deals"');
    expect(html).toContain('aria-current="page"');
    expect(html).not.toContain('href="undefined"');
  });

  it('marks the active tab', () => {
    const html = renderToStaticMarkup(
      <TabNav label="Deal" items={[{ href: '/a', label: 'A', active: true }, { href: '/b', label: 'B' }]} />,
    );
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  });

  it('explains abbreviations on hover and focus', () => {
    const html = renderToStaticMarkup(<Term term="ARR" />);
    expect(html).toContain('Annual recurring revenue');
    // In every language; the page's own is the one shown and read (styles.css).
    expect(html).toContain('data-gloss="de"');
    expect(html).toContain('Jährlich wiederkehrender Umsatz');
    expect(html).toContain('tabindex="0"');
    expect(renderToStaticMarkup(<Term term="XYZ">XYZ</Term>)).toBe('XYZ');
  });

  it('finds abbreviations inside sentences without touching other words', () => {
    const html = renderToStaticMarkup(<Glossed text="ARR, MRR and EV for an LBO; ARRANGE stays." />);
    expect(html.match(/<abbr/g)).toHaveLength(4);
    expect(html).toContain('ARRANGE stays.');
  });

  it('explains the product’s own words, in each language’s own spelling (T-213e)', () => {
    for (const term of ['Drag', 'Cushion', 'Sextant', 'Pre-Diligence', 'Belastung', 'Coussin', 'ドラッグ']) {
      expect(renderToStaticMarkup(<Term term={term} />), term).toContain('<abbr');
    }
    expect(renderToStaticMarkup(<Glossed text="Ein Polster, kein Preis." />)).toContain('Er erhöht nie den Preis.');
  });

  it('explains every abbreviation the product shows', () => {
    for (const term of ['ARR', 'MRR', 'ARPA', 'NRR', 'EV', 'DCF', 'LBO', 'MOIC', 'IRR', 'API', 'AWS', 'NDA', 'HR', 'UTC', 'FX', 'M&A', 'SaaS']) {
      expect(renderToStaticMarkup(<Term term={term} />), term).toContain('<abbr');
    }
  });
});

describe('section accents', () => {
  it('gives a card its registered accent and keeps unaccented cards plain', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { Card, SECTION_ACCENTS, accentFor } = await import('./index');
    const accented = renderToStaticMarkup(<Card section="billing">x</Card>);
    expect(accented).toContain(`--section-accent:${SECTION_ACCENTS[accentFor('billing')]}`);
    expect(renderToStaticMarkup(<Card>x</Card>)).not.toContain('--section-accent');
  });
});

describe('StageTrack (T-213a)', () => {
  const stages = [
    { key: 'SCREENING', label: 'Screening' },
    { key: 'DILIGENCE', label: 'Diligence' },
    { key: 'CLOSED', label: 'Closed' },
  ];

  it('marks only the current stage, and is read only without a move', () => {
    const html = renderToStaticMarkup(<StageTrack label="Stage" stages={stages} current="DILIGENCE" />);
    expect(html).toContain('aria-label="Stage"');
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="step"[^>]*>(?:<[^>]+>)*Diligence/);
    expect(html).not.toContain('<button');
  });

  it('offers every other stage as a button when the person may move it; nothing moves until they confirm', () => {
    const html = renderToStaticMarkup(
      <StageTrack label="Stage" stages={stages} current="DILIGENCE" move={{ action: () => undefined, prompt: 'Move this pact to {stage}?', confirm: 'Move', cancel: 'Cancel' }} />,
    );
    expect(html.match(/<button/g)).toHaveLength(2);
    // The confirmation only appears after a click.
    expect(html).not.toContain('Move this pact to');
    expect(html).not.toContain('<form');
  });
});

describe('StepPanel on a phone (T-213a)', () => {
  it('puts the controls in their own row under the text below 640 px', () => {
    const html = renderToStaticMarkup(<StepPanel label="Tour" icon={null} title="Title" actions={<button type="button">Next</button>} />);
    expect(html).toContain('flex-col gap-3 sm:flex-row');
    expect(html).toMatch(/data-step-panel-actions/);
  });
});

describe('NextStep and Visibility (T-213c)', () => {
  it('draws one step with one button', async () => {
    const { NextStep } = await import('./index');
    const html = renderToStaticMarkup(<NextStep label="Next step" title="Review 3 findings" detail="Drafts wait for a person." action={{ href: '/deals/x/findings', label: 'Review' }} />);
    expect(html).toContain('aria-label="Next step"');
    expect(html).toContain('Review 3 findings');
    expect(html.match(/<a /g)?.length).toBe(1);
    expect(html).toContain('href="/deals/x/findings"');
  });

  it('says who can see, with a lock on a confidential tab', async () => {
    const { Visibility } = await import('./index');
    const open = renderToStaticMarkup(<Visibility link={{ href: '/team', label: 'Who sees what' }}>Visible to your team (2).</Visibility>);
    expect(open).toContain('Visible to your team (2).');
    expect(open).toContain('href="/team"');
    expect(open).not.toContain('<rect');
    const locked = renderToStaticMarkup(<Visibility confidential tone="light">Only your team sees this tab.</Visibility>);
    expect(locked).toContain('<rect');
  });
});

describe('SideNav (T-213d)', () => {
  it('lists every page, marks the current one for assistive technology, and keeps the hint for wide screens', () => {
    const html = renderToStaticMarkup(
      <SideNav
        label="Settings"
        items={[
          { href: '/settings', label: 'You', hint: 'Profile and sign-in', current: true },
          { href: '/settings/organization', label: 'Your organization' },
          { href: '/settings/billing', label: 'Billing' },
        ]}
      />,
    );
    expect(html).toContain('aria-label="Settings"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/href="\/settings"[^>]*aria-current="page"/);
    expect(html).toContain('href="/settings/billing"');
    expect(html).toContain('md:block');
    expect(html).toContain('md:flex-col');
  });
});
