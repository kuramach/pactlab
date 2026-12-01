/**
 * Third-party providers in their own brand (T-203, Kumar 2026-11-30): "we should use the buttons in the same style as
 * that company's UI/UX". One row per provider Pactlab connects to, each naming the provider's own guidelines and the
 * date they were checked. `ProviderButton` reads this table; source lists and badges read `name` and `mark`.
 *
 * - **Official buttons** (`buttons`): a provider that publishes a connect or sign-in button gets that button, with its
 *   wording, colours and logo as published. Where the published image is not stored yet, `asset.stored` is false and
 *   the button is drawn from the published colours and wording only, without inventing the missing logo.
 * - **Logo and colour guidance only** (`style: 'brand'`): the provider's colour with its logo.
 * - **No confirmed guidance, or a logo that needs a licence** (`style: 'neutral'`): white, grey border, the logo
 *   where its use is permitted, else the name alone.
 *
 * Logos are never redrawn. Single-colour marks are the simple-icons 16.35.0 paths (CC0 data; each trademark belongs
 * to its owner), whose `source` is the provider's own brand page; the Microsoft logo is the four squares exactly as
 * Microsoft's sign-in branding guidelines specify. ASSETS.md beside this file lists the usage notes and the official
 * images still to be stored.
 */

export const PROVIDER_ACTIONS = ['connect', 'sign-in', 'install', 'open'] as const;
export type ProviderAction = (typeof PROVIDER_ACTIONS)[number];

/** The languages Pactlab offers; a provider's own wording in each one it publishes. English is always there. */
export type ProviderLocale = 'en' | 'de' | 'fr' | 'ja';
export type ProviderText = { readonly en: string } & Partial<Readonly<Record<Exclude<ProviderLocale, 'en'>, string>>>;

/** A logo as drawn by its owner: one or more shapes, each in its own colour (`currentColor` follows the button). */
export interface ProviderMark {
  readonly viewBox: string;
  readonly shapes: readonly { readonly d: string; readonly fill: string }[];
  /** Where the drawing comes from. */
  readonly source: string;
}

export interface ProviderTheme {
  readonly background: string;
  readonly foreground: string;
  /** A visible border, as the provider's button or the neutral style draws it. */
  readonly border?: string;
  /** The logo's colour, when it differs from the text's. */
  readonly mark?: string;
}

/** A button the provider publishes itself (Add to Slack, Sign in with Microsoft, Connect to QuickBooks…). */
export interface PublishedButton {
  readonly action: ProviderAction;
  readonly text: ProviderText;
  readonly light: ProviderTheme;
  /** The provider's dark variant, where one is published. */
  readonly dark?: ProviderTheme;
  /** The logo the published button carries, or null where the button's own icon is not stored yet. */
  readonly mark: ProviderMark | null;
  /** Published minimum height in CSS pixels, where the guidelines give one. */
  readonly minHeight?: number;
  readonly asset: { readonly stored: boolean; readonly from: string; readonly note: string };
}

export interface ProviderBrand {
  readonly id: string;
  readonly name: string;
  /** The provider's own brand, logo or button guidelines. */
  readonly guidelines: string;
  /** The date `guidelines` was last read (UTC, YYYY-MM-DD). */
  readonly checked: string;
  /** False: no guidance could be confirmed; the neutral style is used and the docs say "guidelines not confirmed". */
  readonly confirmed: boolean;
  /** How every other button for this provider looks. */
  readonly style: 'brand' | 'neutral';
  readonly light: ProviderTheme;
  readonly dark?: ProviderTheme;
  /** The provider's logo, or null where no logo use is permitted without a licence (the name alone is shown). */
  readonly mark: ProviderMark | null;
  readonly buttons: readonly PublishedButton[];
  /** What the guidelines allow and ask, in a line. */
  readonly note: string;
}

const CHECKED = '2026-11-30';

/** The neutral style (T-203): white, the provider's logo, a grey border. */
const NEUTRAL: ProviderTheme = { background: '#FFFFFF', foreground: '#1F2328', border: '#C4C8CE' };
const NEUTRAL_DARK: ProviderTheme = { background: '#FFFFFF', foreground: '#1F2328', border: '#FFFFFF' };

const single = (path: string, fill: string, source: string): ProviderMark => ({ viewBox: '0 0 24 24', shapes: [{ d: path, fill }], source });

/** The Microsoft logo: four squares, 10 px each with a 1 px gap on 21 px (Sign in with Microsoft branding guidelines). */
export const MICROSOFT_MARK: ProviderMark = {
  viewBox: '0 0 21 21',
  shapes: [
    { d: 'M0 0h10v10H0z', fill: '#F25022' },
    { d: 'M11 0h10v10H11z', fill: '#7FBA00' },
    { d: 'M0 11h10v10H0z', fill: '#00A4EF' },
    { d: 'M11 11h10v10H11z', fill: '#FFB900' },
  ],
  source: 'https://learn.microsoft.com/entra/identity-platform/howto-add-branding-in-apps',
};

const MICROSOFT_GUIDELINES = 'https://learn.microsoft.com/entra/identity-platform/howto-add-branding-in-apps';

/** Sign in with Microsoft, as published: light (white, grey border) and dark (#2F2F2F), the logo, Segoe UI 600. */
const SIGN_IN_WITH_MICROSOFT: PublishedButton = {
  action: 'sign-in',
  text: { en: 'Sign in with Microsoft' },
  light: { background: '#FFFFFF', foreground: '#5E5E5E', border: '#8C8C8C' },
  dark: { background: '#2F2F2F', foreground: '#FFFFFF' },
  mark: MICROSOFT_MARK,
  minHeight: 41,
  asset: { stored: false, from: MICROSOFT_GUIDELINES, note: 'Drawn from the published spec (logo, colours, wording); the SVG files on the page are to be stored here.' },
};

/** simple-icons 16.35.0 paths (24×24, one shape each). */
const GITHUB_PATH = 'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12';
const JIRA_PATH = 'M11.571 11.513H0a5.218 5.218 0 0 0 5.232 5.215h2.13v2.057A5.215 5.215 0 0 0 12.575 24V12.518a1.005 1.005 0 0 0-1.005-1.005zm5.723-5.756H5.736a5.215 5.215 0 0 0 5.215 5.214h2.129v2.058a5.218 5.218 0 0 0 5.215 5.214V6.758a1.001 1.001 0 0 0-1.001-1.001zM23.013 0H11.455a5.215 5.215 0 0 0 5.215 5.215h2.129v2.057A5.215 5.215 0 0 0 24 12.483V1.005A1.001 1.001 0 0 0 23.013 0Z';
const TELEGRAM_PATH = 'M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z';
const QUICKBOOKS_PATH = 'M12 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0zm.642 4.1335c.9554 0 1.7296.776 1.7296 1.7332v9.0667h1.6c1.614 0 2.9275-1.3156 2.9275-2.933 0-1.6173-1.3136-2.9333-2.9276-2.9333h-.6654V7.3334h.6654c2.5722 0 4.6577 2.0897 4.6577 4.667 0 2.5774-2.0855 4.6666-4.6577 4.6666H12.642zM7.9837 7.333h3.3291v12.533c-.9555 0-1.73-.7759-1.73-1.7332V9.0662H7.9837c-1.6146 0-2.9277 1.316-2.9277 2.9334 0 1.6175 1.3131 2.9333 2.9277 2.9333h.6654v1.7332h-.6654c-2.5725 0-4.6577-2.0892-4.6577-4.6665 0-2.5771 2.0852-4.6666 4.6577-4.6666Z';
const XERO_PATH = 'M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm6.585 14.655c-1.485 0-2.69-1.206-2.69-2.689 0-1.485 1.207-2.691 2.69-2.691 1.485 0 2.69 1.207 2.69 2.691s-1.207 2.689-2.69 2.689zM7.53 14.644c-.099 0-.192-.041-.267-.116l-2.043-2.04-2.052 2.047c-.069.068-.16.108-.258.108-.202 0-.368-.166-.368-.368 0-.099.04-.191.111-.263l2.04-2.05-2.038-2.047c-.075-.069-.113-.162-.113-.261 0-.203.166-.366.368-.366.098 0 .188.037.258.105l2.055 2.048 2.048-2.045c.069-.071.162-.108.26-.108.211 0 .375.165.375.366 0 .098-.029.188-.104.258l-2.056 2.055 2.055 2.051c.068.069.104.16.104.258 0 .202-.165.368-.365.368h-.01zm8.017-4.591c-.796.101-.882.476-.882 1.404v2.787c0 .202-.165.366-.366.366-.203 0-.367-.165-.368-.366v-4.53c0-.204.16-.366.362-.366.166 0 .316.125.346.289.27-.209.6-.317.93-.317h.105c.195 0 .359.165.359.368 0 .201-.164.352-.375.359 0 0-.09 0-.164.008l.053-.002zm-3.091 2.205H8.625c0 .019.003.037.006.057.02.105.045.211.083.31.194.531.765 1.275 1.829 1.29.33-.003.631-.086.9-.229.21-.12.391-.271.525-.428.045-.058.09-.112.12-.168.18-.229.405-.186.54-.083.164.135.18.391.045.57l-.016.016c-.21.27-.435.495-.689.66-.255.164-.525.284-.811.345-.33.09-.645.104-.975.06-1.095-.135-2.01-.93-2.28-2.01-.06-.21-.09-.42-.09-.645 0-.855.421-1.695 1.125-2.205.885-.615 2.085-.66 3-.075.63.405 1.035 1.021 1.185 1.771.075.419-.21.794-.734.81l.068-.046zm6.129-2.223c-1.064 0-1.931.865-1.931 1.931 0 1.064.866 1.931 1.931 1.931s1.931-.867 1.931-1.931c0-1.065-.866-1.933-1.931-1.933v.002zm0 2.595c-.367 0-.666-.297-.666-.666 0-.367.3-.665.666-.665.367 0 .667.299.667.665 0 .369-.3.667-.667.666zm-8.04-2.603c-.91 0-1.672.623-1.886 1.466v.03h3.776c-.203-.855-.973-1.494-1.891-1.494v-.002z';
const STRIPE_PATH = 'M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z';
const HUBSPOT_PATH = 'M18.164 7.93V5.084a2.198 2.198 0 001.267-1.978v-.067A2.2 2.2 0 0017.238.845h-.067a2.2 2.2 0 00-2.193 2.193v.067a2.196 2.196 0 001.252 1.973l.013.006v2.852a6.22 6.22 0 00-2.969 1.31l.012-.01-7.828-6.095A2.497 2.497 0 104.3 4.656l-.012.006 7.697 5.991a6.176 6.176 0 00-1.038 3.446c0 1.343.425 2.588 1.147 3.607l-.013-.02-2.342 2.343a1.968 1.968 0 00-.58-.095h-.002a2.033 2.033 0 102.033 2.033 1.978 1.978 0 00-.1-.595l.005.014 2.317-2.317a6.247 6.247 0 104.782-11.134l-.036-.005zm-.964 9.378a3.206 3.206 0 113.215-3.207v.002a3.206 3.206 0 01-3.207 3.207z';
const WHATSAPP_PATH = 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z';
const BOX_PATH = 'M.959 5.523c-.54 0-.959.42-.959.899v7.549a4.59 4.59 0 004.613 4.494 4.717 4.717 0 004.135-2.457c.779 1.438 2.337 2.457 4.074 2.457 2.577 0 4.674-2.037 4.674-4.613.06-2.457-2.037-4.495-4.613-4.495-1.738 0-3.295.959-4.074 2.397-.78-1.438-2.338-2.397-4.135-2.397-1.079 0-2.038.36-2.817.899V6.422a.92.92 0 00-.898-.899zM17.602 9.26a.95.95 0 00-.704.158c-.36.3-.479.899-.18 1.318l2.397 3.116-2.396 3.115c-.3.42-.24.96.18 1.26.419.3 1.016.298 1.316-.122l2.039-2.636 2.096 2.697c.3.36.899.419 1.318.12.36-.3.42-.84.121-1.259l-2.338-3.115 2.338-3.057c.3-.419.298-1.018-.121-1.318-.48-.3-1.019-.24-1.318.18l-2.096 2.576-2.04-2.695c-.149-.18-.373-.3-.612-.338zM4.613 11.154c1.558 0 2.817 1.26 2.817 2.758 0 1.558-1.259 2.756-2.817 2.756-1.558 0-2.816-1.198-2.816-2.756 0-1.498 1.258-2.758 2.816-2.758zm8.27 0c1.558 0 2.816 1.26 2.816 2.758-.06 1.558-1.318 2.756-2.816 2.756-1.558 0-2.817-1.198-2.817-2.756 0-1.498 1.259-2.758 2.817-2.758Z';

const SI = 'simple-icons 16.35.0';

/**
 * Every provider Pactlab connects to (the ids in `@pactlab/connectors`' `CONNECTOR_PROVIDERS`, which a test holds
 * to this table). A new connector ships with its row, verified from the provider's own guidelines.
 */
export const PROVIDER_BRANDS = {
  slack: {
    id: 'slack',
    name: 'Slack',
    guidelines: 'https://api.slack.com/docs/slack-button',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    // Slack asked simple-icons to remove its logo; the logo comes only from Slack's own media kit.
    mark: null,
    buttons: [
      {
        action: 'install',
        text: { en: 'Add to Slack' },
        light: { background: '#FFFFFF', foreground: '#000000', border: '#DDDDDD' },
        dark: { background: '#4A154B', foreground: '#FFFFFF' },
        mark: null,
        minHeight: 40,
        asset: { stored: false, from: 'https://api.slack.com/docs/slack-button', note: 'The Add to Slack button image (with the Slack logo) is to be stored here; until then the wording and colours only.' },
      },
    ],
    note: 'The App Directory asks for a visible "Add to Slack" button for installing. The Slack logo is used only from Slack\'s media kit, never redrawn.',
  },
  teams: {
    id: 'teams',
    name: 'Microsoft Teams',
    guidelines: MICROSOFT_GUIDELINES,
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    // The Teams logo is not offered for third-party buttons; Microsoft's sign-in button carries the Microsoft logo.
    mark: null,
    buttons: [SIGN_IN_WITH_MICROSOFT],
    note: 'Installing goes through Microsoft sign-in, so it uses Sign in with Microsoft as published. Other Teams buttons are neutral and name Teams in text.',
  },
  line: {
    id: 'line',
    name: 'LINE',
    guidelines: 'https://developers.line.biz/en/docs/line-login/login-button/',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    mark: null,
    buttons: [
      {
        action: 'sign-in',
        text: { en: 'Log in with LINE', ja: 'LINEでログイン' },
        light: { background: '#06C755', foreground: '#FFFFFF' },
        mark: null,
        minHeight: 44,
        asset: { stored: false, from: 'https://developers.line.biz/en/docs/line-login/login-button/', note: 'The LINE Login button template (icon and speech bubble) is to be stored here; until then the published green and wording only.' },
      },
    ],
    note: 'LINE Login has its own button: LINE green, the LINE icon, "Log in with LINE" (Japanese "LINEでログイン"), no line breaks.',
  },
  telegram: {
    id: 'telegram',
    name: 'Telegram',
    guidelines: 'https://telegram.org/tour/screenshots',
    checked: CHECKED,
    confirmed: true,
    style: 'brand',
    light: { background: '#26A5E4', foreground: '#FFFFFF', mark: '#FFFFFF' },
    mark: single(TELEGRAM_PATH, 'currentColor', SI),
    buttons: [],
    note: 'Telegram\'s logos may be used for buttons that open Telegram, unaltered (no recolouring, rotation or outline), without implying Telegram endorses Pactlab.',
  },
  whatsapp: {
    id: 'whatsapp',
    name: 'WhatsApp',
    guidelines: 'https://about.meta.com/brand/resources/whatsapp/whatsapp-brand',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: { ...NEUTRAL, mark: '#25D366' },
    dark: { ...NEUTRAL_DARK, mark: '#25D366' },
    mark: single(WHATSAPP_PATH, 'currentColor', SI),
    buttons: [],
    note: 'The WhatsApp glyph in WhatsApp green on white, unaltered.',
  },
  'google-drive': {
    id: 'google-drive',
    name: 'Google Drive',
    guidelines: 'https://developers.google.com/drive/branding',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    // The Drive logo is full colour only; it is to be stored from Google's page, never drawn in one colour.
    mark: null,
    buttons: [],
    note: 'The Google Drive logo needs no pre-approval but must be used as downloaded, in full colour. Until it is stored, the name alone on the neutral button.',
  },
  'google-maps': {
    id: 'google-maps',
    name: 'Google Maps',
    guidelines: 'https://developers.google.com/maps/documentation/places/web-service/policies',
    checked: CHECKED,
    confirmed: false,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    mark: null,
    buttons: [],
    note: 'Guidelines not confirmed this session. Server-side only (listing photos from Places): a text label in source lists, and Google\'s attribution wherever its photos show.',
  },
  onedrive: {
    id: 'onedrive',
    name: 'OneDrive',
    guidelines: MICROSOFT_GUIDELINES,
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    mark: null,
    buttons: [SIGN_IN_WITH_MICROSOFT],
    note: 'Reached through Microsoft sign-in, so the sign-in button is Sign in with Microsoft as published.',
  },
  box: {
    id: 'box',
    name: 'Box',
    guidelines: 'https://www.box.com/en-gb/about-us/press',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: { ...NEUTRAL, mark: '#0061D5' },
    dark: { ...NEUTRAL_DARK, mark: '#0061D5' },
    mark: single(BOX_PATH, 'currentColor', SI),
    buttons: [],
    note: 'The Box logo in Box blue from Box\'s press page, on the neutral button.',
  },
  github: {
    id: 'github',
    name: 'GitHub',
    guidelines: 'https://github.com/logos',
    checked: CHECKED,
    confirmed: true,
    style: 'brand',
    light: { background: '#181717', foreground: '#FFFFFF', mark: '#FFFFFF' },
    dark: { background: '#FFFFFF', foreground: '#181717', mark: '#181717' },
    mark: single(GITHUB_PATH, 'currentColor', SI),
    buttons: [],
    note: 'The GitHub mark in black or white only, unaltered, to link to GitHub or show an integration with it.',
  },
  jira: {
    id: 'jira',
    name: 'Jira',
    guidelines: 'https://atlassian.design/foundations/logos/',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: { ...NEUTRAL, mark: '#0052CC' },
    dark: { ...NEUTRAL_DARK, mark: '#0052CC' },
    mark: single(JIRA_PATH, 'currentColor', SI),
    buttons: [],
    note: 'Atlassian\'s logo library offers the one-colour Jira logo in Atlassian blue; unaltered, on the neutral button.',
  },
  docusign: {
    id: 'docusign',
    name: 'Docusign',
    guidelines: 'https://www.docusign.com/IP/trademark-general',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    // Docusign's logo needs a Brand Asset Licence; the word mark may be used to refer to Docusign.
    mark: null,
    buttons: [],
    note: 'Logos need a Brand Asset Licence Request; the name alone on the neutral button until one is granted.',
  },
  buildium: {
    id: 'buildium',
    name: 'Buildium',
    guidelines: 'https://www.buildium.com/',
    checked: CHECKED,
    confirmed: false,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    mark: null,
    buttons: [],
    note: 'Guidelines not confirmed: Buildium publishes no brand or button guidance Pactlab could read (T-201). The name alone on the neutral button.',
  },
  boldsign: {
    id: 'boldsign',
    name: 'BoldSign',
    guidelines: 'https://boldsign.com/',
    checked: CHECKED,
    confirmed: false,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    mark: null,
    buttons: [],
    note: 'Guidelines not confirmed: no published brand or button guidance found. The name alone on the neutral button.',
  },
  stripe: {
    id: 'stripe',
    name: 'Stripe',
    guidelines: 'https://stripe.com/newsroom/information',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: { ...NEUTRAL, mark: '#635BFF' },
    dark: { ...NEUTRAL_DARK, mark: '#635BFF' },
    mark: single(STRIPE_PATH, 'currentColor', SI),
    buttons: [],
    note: 'The Stripe "S" from Stripe\'s newsroom assets in Stripe blurple, on the neutral button.',
  },
  quickbooks: {
    id: 'quickbooks',
    name: 'QuickBooks',
    guidelines: 'https://developer.intuit.com/app/developer/qbo/docs/go-live/publish-app/technical-requirements',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: { ...NEUTRAL, mark: '#2CA01C' },
    dark: { ...NEUTRAL_DARK, mark: '#2CA01C' },
    mark: single(QUICKBOOKS_PATH, 'currentColor', SI),
    buttons: [
      {
        action: 'connect',
        // Intuit publishes the button in English and French; French text is used once the French image is stored.
        text: { en: 'Connect to QuickBooks' },
        light: { background: '#2CA01C', foreground: '#FFFFFF', mark: '#FFFFFF' },
        mark: single(QUICKBOOKS_PATH, 'currentColor', SI),
        minHeight: 36,
        asset: { stored: false, from: 'https://developer.intuit.com/app/developer/qbo/docs/go-live/publish-app/technical-requirements', note: 'The Connect to QuickBooks images (base and hover, English and French, SVG and PNG) are to be stored here; until then the QuickBooks logo, green and wording.' },
      },
    ],
    note: 'Intuit\'s app review requires the "Connect to QuickBooks" button where connections are managed, replaced by Disconnect once connected.',
  },
  xero: {
    id: 'xero',
    name: 'Xero',
    guidelines: 'https://developer.xero.com/static/otherfiles/xero-app-partner-brand-guidelines.pdf',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: { ...NEUTRAL, mark: '#13B5EA' },
    dark: { ...NEUTRAL_DARK, mark: '#13B5EA' },
    mark: single(XERO_PATH, 'currentColor', SI),
    buttons: [
      {
        action: 'connect',
        text: { en: 'Connect to Xero' },
        light: { background: '#13B5EA', foreground: '#FFFFFF', mark: '#FFFFFF' },
        mark: single(XERO_PATH, 'currentColor', SI),
        minHeight: 40,
        asset: { stored: false, from: 'https://developer.xero.com/static/otherfiles/xero-app-partner-brand-guidelines.pdf', note: 'The Connect to Xero button from the app partner kit is to be stored here; until then the Xero logo, blue and wording.' },
      },
    ],
    note: 'Xero\'s app partner guidelines: its assets at no less than 40 px high on screen, Pactlab\'s brand dominant, the Xero name never in Pactlab\'s.',
  },
  netsuite: {
    id: 'netsuite',
    name: 'NetSuite',
    guidelines: 'https://www.oracle.com/legal/trademarks/',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    // Oracle logos need Oracle's written authorization; the NetSuite name may refer to the product.
    mark: null,
    buttons: [],
    note: 'Oracle logos need written authorization; the NetSuite name alone, referring to the product, on the neutral button.',
  },
  salesforce: {
    id: 'salesforce',
    name: 'Salesforce',
    guidelines: 'https://www.salesforce.com/company/legal/tmcusageguidelines/',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    mark: null,
    buttons: [],
    note: 'Logos only from official files under a partner agreement; the Salesforce name, less prominent than Pactlab\'s, on the neutral button.',
  },
  hubspot: {
    id: 'hubspot',
    name: 'HubSpot',
    guidelines: 'https://www.hubspot.com/style-guide',
    checked: CHECKED,
    confirmed: true,
    style: 'neutral',
    light: { ...NEUTRAL, mark: '#FF7A59' },
    dark: { ...NEUTRAL_DARK, mark: '#FF7A59' },
    mark: single(HUBSPOT_PATH, 'currentColor', SI),
    buttons: [],
    note: 'The HubSpot sprocket in HubSpot orange from HubSpot\'s style guide, on the neutral button.',
  },
  plaid: {
    id: 'plaid',
    name: 'Plaid',
    guidelines: 'https://plaid.com/docs/link/web/',
    checked: CHECKED,
    confirmed: false,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    mark: null,
    buttons: [],
    note: 'Guidelines not confirmed: Plaid Link (T-200d) opens Plaid\'s own window over the page. The name alone on the neutral button until Plaid\'s brand guidance is checked.',
  },
  rentcast: {
    id: 'rentcast',
    name: 'RentCast',
    guidelines: 'https://www.rentcast.io/',
    checked: CHECKED,
    confirmed: false,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    mark: null,
    buttons: [],
    note: 'Guidelines not confirmed. Server-side only (market rents): a text label in source lists.',
  },
  imf: {
    id: 'imf',
    name: 'IMF',
    guidelines: 'https://www.imf.org/external/terms.htm',
    checked: CHECKED,
    confirmed: false,
    style: 'neutral',
    light: NEUTRAL,
    dark: NEUTRAL_DARK,
    mark: null,
    buttons: [],
    note: 'Guidelines not confirmed. Server-side only (macro forecasts): a text label in source lists; no logo use.',
  },
} as const satisfies Readonly<Record<string, ProviderBrand>>;

export type ProviderId = keyof typeof PROVIDER_BRANDS;

export const PROVIDER_IDS = Object.keys(PROVIDER_BRANDS) as ProviderId[];

export const isProviderId = (value: unknown): value is ProviderId => typeof value === 'string' && Object.hasOwn(PROVIDER_BRANDS, value);

/** The provider's row; a typed id always has one. */
export function providerBrand(id: ProviderId): ProviderBrand {
  return PROVIDER_BRANDS[id];
}

/** The provider's own button for an action, if it publishes one. */
export function publishedButton(id: ProviderId, action: ProviderAction): PublishedButton | undefined {
  return providerBrand(id).buttons.find((button) => button.action === action);
}

/** A provider's wording in the reader's language where it publishes one, else its English (never a home-made translation). */
export function providerText(text: ProviderText, locale: string | undefined): string {
  const language = (locale ?? 'en').slice(0, 2) as ProviderLocale;
  return (language !== 'en' ? text[language] : undefined) ?? text.en;
}
