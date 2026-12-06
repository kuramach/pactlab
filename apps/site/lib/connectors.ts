import { CONNECTOR_CATEGORIES, connectorStatus, SHOWN_CONNECTORS, PROVIDER_BRANDS, type ConnectorCategoryId, type ConnectorMethod, type ConnectorStatus, type LiveConnectorSwitches, type ProviderMark } from '@pactlab/ui/connectors';
// The live environment decides what is live (T-214i, T-214j): the page never types a status.
import { prodConfig } from '../../../infra/cdk/config/prod';
import { CONNECTOR_STATUS, connectorState, type ConnectorState } from './connector-status';
import { site } from './i18n/catalog';
import type { Locale } from './i18n/locales';

/** The live environment's connector switches, read from `infra/cdk/config/prod.ts`. */
export const LIVE_SWITCHES: LiveConnectorSwitches = { buildiumLive: prodConfig.service?.buildiumLive === true };

/** What the build read from the app (`lib/connector-status.json`), else the static gate with these switches. */
export const SITE_CONNECTOR_STATE: ConnectorState = connectorState(CONNECTOR_STATUS, LIVE_SWITCHES);

export interface ConnectorRowView {
  readonly id: string;
  readonly name: string;
  readonly proves: string;
  readonly method: ConnectorMethod;
  readonly status: ConnectorStatus;
  /** The provider's logo where its guidelines permit one; else the name alone. */
  readonly mark: ProviderMark | null;
  readonly colour: string | undefined;
}

export interface ConnectorGroupView {
  readonly id: ConnectorCategoryId;
  readonly title: string;
  readonly body: string;
  readonly rows: readonly ConnectorRowView[];
}

/** Every shown connector (never a hidden one), grouped by category, in the reader's language (provider names as the brand writes them). */
export function connectorGroups(locale: Locale, state: ConnectorState = SITE_CONNECTOR_STATE): readonly ConnectorGroupView[] {
  const words = site(locale).ui.connectors;
  return CONNECTOR_CATEGORIES.map((category) => ({
    id: category,
    ...words.categories[category],
    rows: SHOWN_CONNECTORS.filter((entry) => entry.category === category).map((entry) => {
      const brand = entry.brand ? PROVIDER_BRANDS[entry.brand] : null;
      return {
        id: entry.id,
        name: entry.name,
        proves: words.proves[entry.id] ?? entry.proves,
        method: entry.method,
        status: connectorStatus(entry, state.switches, state.configured),
        mark: brand?.mark ?? null,
        // On a white page: a brand-style mark in its brand colour (GitHub black, Telegram blue), else as the neutral button draws it.
        colour: brand ? (brand.style === 'brand' ? brand.light.background : (brand.light.mark ?? brand.light.foreground)) : undefined,
      };
    }),
  })).filter((group) => group.rows.length > 0);
}
