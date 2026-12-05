import { configuredConnectors, publicConnectorStatusSchema, type PublicConnectorStatus } from '@pactlab/contracts';
import type { LiveConnectorSwitches } from '@pactlab/ui/connectors';
import stored from './connector-status.json';

/**
 * Which connectors are live (T-214j), as the site's build read them from the app, the way it reads the price books:
 *
 * - **Published builds** (scripts/connector-status.ts) read `GET /v1/public/connectors/status` from the app and write
 *   it to connector-status.json first, so a key loaded with `scripts/channel-key.sh` (or a connector key script) turns
 *   its connector live at the next publish, with no code change.
 * - **The app unreachable, or no app address** (tests, a local build): the static gate, said in the build log. Unlike
 *   prices, a status cannot mislead anyone about money, so the build never fails on it.
 */
export interface StoredConnectorStatus {
  /** Where it was read; `static` for the catalog's own gate. */
  readonly source: string;
  readonly status: PublicConnectorStatus | null;
}

export const STATIC_CONNECTOR_STATUS: StoredConnectorStatus = { source: 'static', status: null };

export function readConnectorStatus(value: unknown): StoredConnectorStatus {
  const source = typeof value === 'object' && value !== null && typeof (value as { source?: unknown }).source === 'string' ? (value as { source: string }).source : null;
  if (!source) throw new Error('connector-status.json has no source');
  const status = (value as { status?: unknown }).status;
  return { source, status: status === null || status === undefined ? null : publicConnectorStatusSchema.parse(status) };
}

export const CONNECTOR_STATUS: StoredConnectorStatus = readConnectorStatus(stored);

/** What decides each connector's status on the page: the app's answer, or the live config's switches and no keys. */
export interface ConnectorState {
  readonly switches: LiveConnectorSwitches;
  readonly configured: ReadonlySet<string>;
}

export function connectorState(stored: StoredConnectorStatus, fallback: LiveConnectorSwitches): ConnectorState {
  return stored.status ? { switches: stored.status.switches, configured: configuredConnectors(stored.status) } : { switches: fallback, configured: new Set() };
}

/**
 * The build step: read the app's status at `url`. Any failure (unreachable, an error status, a body that doesn't
 * check) falls back to the static gate with a warning; it never throws.
 */
export async function fetchConnectorStatus(url: string | undefined, fetcher: typeof fetch = fetch): Promise<{ stored: StoredConnectorStatus; warning: string | null }> {
  if (!url) return { stored: STATIC_CONNECTOR_STATUS, warning: null };
  try {
    const response = await fetcher(url, { headers: { accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return { stored: { source: url, status: publicConnectorStatusSchema.parse(await response.json()) }, warning: null };
  } catch (error) {
    return { stored: STATIC_CONNECTOR_STATUS, warning: `Could not read the connector status (${(error as Error).message}); every connector waiting on a key shows "coming soon".` };
  }
}
