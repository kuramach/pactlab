import { CONNECTOR_CATALOG, CONNECTOR_CATEGORIES, connectorStatus, PROVIDER_BRANDS, type ConnectorCategoryId, type ConnectorMethod, type ConnectorStatus, type LiveConnectorSwitches, type ProviderMark } from '@pactlab/ui/connectors';
// The live environment's own config decides what is live (T-214i): the page never types a status.
import { prodConfig } from '../../../infra/cdk/config/prod';
import { site } from './i18n/catalog';
import type { Locale } from './i18n/locales';

/** The live environment's connector switches, read from `infra/cdk/config/prod.ts`. */
export const LIVE_SWITCHES: LiveConnectorSwitches = { buildiumLive: prodConfig.service?.buildiumLive === true };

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

/** Every connector in the catalog, grouped by category, in the reader's language (provider names as the brand writes them). */
export function connectorGroups(locale: Locale): readonly ConnectorGroupView[] {
  const words = site(locale).ui.connectors;
  return CONNECTOR_CATEGORIES.map((category) => ({
    id: category,
    ...words.categories[category],
    rows: CONNECTOR_CATALOG.filter((entry) => entry.category === category).map((entry) => {
      const brand = entry.brand ? PROVIDER_BRANDS[entry.brand] : null;
      return {
        id: entry.id,
        name: entry.name,
        proves: words.proves[entry.id] ?? entry.proves,
        method: entry.method,
        status: connectorStatus(entry, LIVE_SWITCHES),
        mark: brand?.mark ?? null,
        // On a white page: a brand-style mark in its brand colour (GitHub black, Telegram blue), else as the neutral button draws it.
        colour: brand ? (brand.style === 'brand' ? brand.light.background : (brand.light.mark ?? brand.light.foreground)) : undefined,
      };
    }),
  })).filter((group) => group.rows.length > 0);
}
