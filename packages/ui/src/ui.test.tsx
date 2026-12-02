import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { AreaSteps, ChatMark, chatMarkFacing, AiBadge, AiMark, AppShell, Badge, Breadcrumbs, Button, cn, ConfirmButton, DataTable, EmptyState, FileDrop, Glossed, HumanBadge, HumanMark, Notice, PageSkeleton, SectionChips, SideNav, StageTrack, StepPanel, TabNav, TBody, Td, TEmpty, Term, Th, THead, Tr, TYPE_SCALE } from './index';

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

  it('an empty state draws the empty flask, names what is missing and offers one action (T-213f)', () => {
    const html = renderToStaticMarkup(<EmptyState title="No findings yet" description="Findings appear once evidence is in." action={<a href="/sources">Add evidence</a>} />);
    expect(html).toContain('data-empty-flask');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('data-mark');
    expect(html.indexOf('data-empty-flask')).toBeLessThan(html.indexOf('No findings yet'));
    expect(html).toContain('href="/sources"');
    expect(renderToStaticMarkup(<EmptyState title="None" description="d" />)).not.toContain('<a');
  });

  it('data table: column heads stay put, figures right-aligned in tabular numerals, hairline rows (T-213f)', () => {
    const html = renderToStaticMarkup(
      <DataTable label="Revenue by year" footer={<p>Pager</p>}>
        <THead>
          <Tr>
            <Th>Year</Th>
            <Th numeric>Revenue</Th>
          </Tr>
        </THead>
        <TBody>
          <Tr>
            <Td>FY2025</Td>
            <Td numeric>USD 19,002,300</Td>
          </Tr>
          <TEmpty columns={2}>Nothing</TEmpty>
        </TBody>
      </DataTable>,
    );
    expect(html).toContain('aria-label="Revenue by year"');
    expect(html).toMatch(/<th scope="col" class="[^"]*sticky top-0[^"]*"/);
    expect(html).toMatch(/<th scope="col" class="[^"]*text-right[^"]*">Revenue/);
    expect(html).toMatch(/<td data-numeric="" class="[^"]*text-right[^"]*">USD 19,002,300/);
    expect(html).toContain('divide-y');
    expect(html).toContain('colSpan="2"');
    expect(html).toContain('Pager');
    expect(renderToStaticMarkup(<DataTable label="x" scroll><tbody /></DataTable>)).toContain('max-h-[70vh]');
  });

  it('notice: four tones, each with its own shape; only an error interrupts (T-213f)', () => {
    const tones = ['info', 'warning', 'success', 'error'] as const;
    const shapes = new Set<string>();
    for (const tone of tones) {
      const html = renderToStaticMarkup(<Notice tone={tone} title="Heads up" action={<a href="/x">Fix</a>}>Body</Notice>);
      expect(html).toContain(`data-notice="${tone}"`);
      expect(html).toContain(tone === 'error' ? 'role="alert"' : 'role="status"');
      shapes.add(html.match(/<svg[\s\S]*?<\/svg>/)?.[0].replace(/class="[^"]*"/g, '') ?? '');
    }
    expect(shapes.size).toBe(4);
  });

  it('section chips: one nav, the current chip marked, a host link component when given (T-213f)', () => {
    const items = [
      { href: '/a', label: 'Finances', current: true },
      { href: '/b', label: 'Valuation' },
    ];
    const html = renderToStaticMarkup(<SectionChips label="Pact sections" items={items} />);
    expect(html).toContain('<nav aria-label="Pact sections"');
    expect(html).toMatch(/<a href="\/a" aria-current="page" class="[^"]*font-semibold/);
    expect(html).not.toMatch(/href="\/b" aria-current/);
    const Link = ({ href, children, ...rest }: { href: string; children?: ReactNode; className?: string }) => <a data-host="" href={href} {...rest}>{children}</a>;
    expect(renderToStaticMarkup(<SectionChips label="x" items={items} link={Link} />)).toContain('data-host');
  });

  it('area steps: numbered steps in order, the current one marked as the step, hints folded on a phone (T-213g)', () => {
    const steps = [
      { href: '/c', title: 'Collect', hint: 'Every way in' },
      { href: '/r', title: 'Review', hint: 'Waiting for a person', current: true },
      { href: '/b', title: 'Browse', hint: 'Every record' },
    ];
    const html = renderToStaticMarkup(<AreaSteps label="Evidence steps" steps={steps} />);
    expect(html).toContain('<nav aria-label="Evidence steps"');
    expect(html).toContain('<ol');
    expect(html).toMatch(/<a href="\/r" aria-current="step"/);
    expect(html).not.toMatch(/href="\/c" aria-current/);
    expect(html.indexOf('Collect')).toBeLessThan(html.indexOf('Review'));
    expect(html).toMatch(/hidden[^"]*sm:block[^"]*">Every way in/);
    expect(html).toContain('>2</span>');
  });

  it('page skeleton: one busy status for screen readers, grey shapes hidden from them (T-213f)', () => {
    const html = renderToStaticMarkup(<PageSkeleton label="Loading findings" shape="table" rows={3} />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('Loading findings');
    expect(html.match(/data-skeleton/g)?.length).toBeGreaterThan(3);
    expect(html).toMatch(/<span aria-hidden="true" data-skeleton/);
  });

  it('type scale: five steps, and they merge as sizes, never as colours (T-213f)', () => {
    expect(Object.keys(TYPE_SCALE)).toEqual(['title', 'section', 'body', 'small', 'label']);
    expect(cn('text-small text-foreground', 'text-muted-foreground')).toBe('text-small text-muted-foreground');
    expect(cn('text-base', TYPE_SCALE.section)).not.toContain('text-base');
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

  it('names a group of short pages under one heading, its pages nested beneath it (T-213i)', () => {
    const html = renderToStaticMarkup(
      <SideNav
        label="Settings"
        items={[
          {
            label: 'You',
            items: [
              { href: '/settings', label: 'Profile' },
              { href: '/settings/preferences', label: 'Preferences', current: true },
            ],
          },
          { href: '/settings/billing', label: 'Billing' },
        ]}
      />,
    );
    expect(html).toContain('<ul aria-label="You"');
    expect(html).not.toMatch(/<a[^>]*>You</);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/href="\/settings\/preferences"[^>]*aria-current="page"/);
    expect(html.indexOf('/settings/preferences')).toBeLessThan(html.indexOf('/settings/billing'));
  });
});
