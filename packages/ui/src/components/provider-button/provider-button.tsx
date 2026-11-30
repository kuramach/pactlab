import type { AnchorHTMLAttributes, ButtonHTMLAttributes, CSSProperties } from 'react';
import { cn } from '../../utils';
import { providerBrand, providerText, publishedButton, type ProviderAction, type ProviderId, type ProviderMark, type ProviderTheme } from './brands';

/**
 * The one way to render a button that connects to, signs in with, installs or opens a third-party provider (T-203,
 * docs/ui-patterns.md). It draws the provider's own published button where there is one (Add to Slack, Sign in with
 * Microsoft, Log in with LINE, Connect to QuickBooks, Connect to Xero), in the provider's wording for the reader's
 * language where published; otherwise the provider's brand or the neutral style from `PROVIDER_BRANDS`. Every other
 * button stays on `Button`.
 *
 * `label` is Pactlab's own words for the action ("Connect Microsoft Teams"). It is the visible text unless the
 * provider publishes its own, and it is always part of the accessible name.
 */
interface Common {
  readonly provider: ProviderId;
  readonly action: ProviderAction;
  readonly label: string;
  /** The reader's language (`en`, `de`, `fr`, `ja`), for the provider's own localized wording. */
  readonly locale?: string | undefined;
  /** The surface it sits on: `dark` uses the provider's dark variant where one is published. */
  readonly theme?: 'light' | 'dark';
  readonly size?: 'sm' | 'default';
  readonly className?: string;
}

export type ProviderButtonProps = Common &
  (
    | ({ readonly href?: undefined } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | keyof Common>)
    | ({ readonly href: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'children' | 'href' | keyof Common>)
  );

/** What the button shows and how, for a provider and action: shared by the web app and Rinse, and by tests. */
export function providerButtonLook(provider: ProviderId, action: ProviderAction, label: string, locale?: string, theme: 'light' | 'dark' = 'light') {
  const brand = providerBrand(provider);
  const published = publishedButton(provider, action);
  const colours: ProviderTheme = published ? ((theme === 'dark' ? published.dark : undefined) ?? published.light) : ((theme === 'dark' ? brand.dark : undefined) ?? brand.light);
  const text = published ? providerText(published.text, locale) : label;
  return {
    brand,
    kind: published ? ('official' as const) : brand.style,
    text,
    // The visible words first (WCAG label in name), then what the button does in Pactlab when that differs.
    accessibleName: text === label ? label : `${text}: ${label}`,
    colours,
    mark: published ? published.mark : brand.mark,
    minHeight: published?.minHeight,
    assetStored: published ? published.asset.stored : true,
  };
}

export function ProviderLogo({ mark, colour, className }: { mark: ProviderMark; colour?: string | undefined; className?: string }) {
  return (
    <svg viewBox={mark.viewBox} aria-hidden="true" focusable="false" data-mark="provider" className={className ?? 'h-4 w-4 shrink-0'} style={colour ? { color: colour } : undefined}>
      {mark.shapes.map((shape) => (
        <path key={shape.d.slice(0, 24) + shape.fill} d={shape.d} fill={shape.fill} />
      ))}
    </svg>
  );
}

export function ProviderButton(props: ProviderButtonProps) {
  const { provider, action, label, locale, theme = 'light', size = 'default', className, ...rest } = props;
  const look = providerButtonLook(provider, action, label, locale, theme);
  const style: CSSProperties = {
    backgroundColor: look.colours.background,
    color: look.colours.foreground,
    borderColor: look.colours.border ?? 'transparent',
    ...(look.minHeight && size === 'default' ? { minHeight: look.minHeight } : {}),
  };
  const classes = cn(
    'inline-flex items-center justify-center gap-2 rounded-md border text-sm font-semibold transition-[filter] hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
    size === 'sm' ? 'h-8 px-3' : 'h-10 px-4',
    className,
  );
  const data = { 'data-provider': provider, 'data-action': action, 'data-look': look.kind, 'data-asset': look.assetStored ? 'stored' : 'pending' };
  const content = (
    <>
      {look.mark ? <ProviderLogo mark={look.mark} colour={look.colours.mark ?? look.colours.foreground} className={size === 'sm' ? 'h-4 w-4 shrink-0' : 'h-5 w-5 shrink-0'} /> : null}
      <span>{look.text}</span>
    </>
  );
  const name = look.accessibleName === look.text ? {} : { 'aria-label': look.accessibleName };
  if (rest.href !== undefined) {
    const anchor = rest as AnchorHTMLAttributes<HTMLAnchorElement>;
    return (
      <a {...anchor} {...data} {...name} className={classes} style={style}>
        {content}
      </a>
    );
  }
  const { type = 'button', ...button } = rest as ButtonHTMLAttributes<HTMLButtonElement>;
  return (
    <button type={type} {...button} {...data} {...name} className={classes} style={style}>
      {content}
    </button>
  );
}
