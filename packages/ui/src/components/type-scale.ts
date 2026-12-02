/**
 * The type scale and spacing rhythm (T-213f, review item 21; docs/ui-patterns.md). Five steps, defined as Tailwind
 * tokens in `styles.css` (`text-title`, `text-section`, `text-body`, `text-small`, `text-label`), and an 8-point
 * rhythm: gaps and padding in steps of 8 px (`gap-2`, `gap-4`, `gap-6`, `p-4`, `p-6`; 4 px only inside a control).
 * The shared components use these, so screens follow without each being edited.
 */
export const TYPE_SCALE = {
  /** A page's one heading. */
  title: 'text-title font-extrabold tracking-tight',
  /** A section or card heading. */
  section: 'text-section font-bold tracking-tight',
  /** Running text. */
  body: 'text-body',
  /** Secondary text: hints, table cells, captions. */
  small: 'text-small',
  /** Column heads, eyebrows and badges: the smallest step; nothing on screen is smaller. */
  label: 'text-label font-bold uppercase tracking-wide',
} as const;

export type TypeStep = keyof typeof TYPE_SCALE;

/** The spacing rhythm, in Tailwind steps of 4 px: every gap and padding a shared component uses is one of these. */
export const SPACE = { tight: 2, item: 4, block: 6, page: 8 } as const;
