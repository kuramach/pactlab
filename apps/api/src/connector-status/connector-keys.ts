import type { PublicConnectorStatus } from '@pactlab/contracts';

/**
 * The variables Pactlab's own key for each credential-gated connector loads into (T-214j): the deploy creates each
 * secret `unset` (infra/cdk/lib/compute.ts), and `scripts/channel-key.sh` and the connector key scripts load it, then
 * restart the API. A connector is configured when every one of its variables is set and isn't `unset`.
 *
 * Jira lists none: a seller connects with their own Atlassian token, and live access waits on Atlassian, not on a key
 * of Pactlab's. A test holds this map to the catalog's credential-gated connectors, so a new one cannot be missed.
 * WhatsApp is not here: it is hidden until Kumar turns it on (deferred 2026-11-27).
 */
export const CONNECTOR_KEYS: Readonly<Record<string, readonly string[]>> = {
  quickbooks: ['QUICKBOOKS_CLIENT_ID', 'QUICKBOOKS_CLIENT_SECRET'],
  xero: ['XERO_CLIENT_ID', 'XERO_CLIENT_SECRET'],
  netsuite: ['NETSUITE_CLIENT_ID', 'NETSUITE_CLIENT_SECRET'],
  plaid: ['PLAID_CLIENT_ID', 'PLAID_SECRET'],
  salesforce: ['SALESFORCE_CLIENT_ID', 'SALESFORCE_CLIENT_SECRET'],
  hubspot: ['HUBSPOT_CLIENT_ID', 'HUBSPOT_CLIENT_SECRET'],
  github: ['GITHUB_APP_ID', 'GITHUB_APP_SLUG', 'GITHUB_APP_PRIVATE_KEY_PATH'],
  jira: [],
  'google-drive': ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET'],
  onedrive: ['MICROSOFT_OAUTH_CLIENT_ID', 'MICROSOFT_OAUTH_CLIENT_SECRET'],
  docusign: ['DOCUSIGN_INTEGRATION_KEY', 'DOCUSIGN_CLIENT_SECRET'],
  boldsign: ['BOLDSIGN_API_KEY'],
  rentcast: ['RENTCAST_API_KEY'],
  'google-maps': ['GOOGLE_MAPS_API_KEY'],
  slack: ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_SIGNING_SECRET'],
  teams: ['TEAMS_BOT_APP_ID', 'TEAMS_BOT_APP_PASSWORD'],
  line: ['LINE_CHANNEL_ACCESS_TOKEN', 'LINE_CHANNEL_SECRET', 'LINE_LOGIN_CHANNEL_ID', 'LINE_LOGIN_CHANNEL_SECRET', 'LINE_BASIC_ID'],
  telegram: ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_USERNAME', 'TELEGRAM_WEBHOOK_SECRET'],
};

const loaded = (value: string | undefined) => value !== undefined && value.trim() !== '' && value.trim() !== 'unset';

/**
 * What the status endpoint answers, from this process's environment: per connector only whether its key is loaded,
 * never a value or a variable's name. Read once at startup; a key script restarts the API, so a new key is read.
 */
export function publicConnectorStatus(env: Readonly<Record<string, string | undefined>>, switches: { buildiumLive: boolean }): PublicConnectorStatus {
  return {
    connectors: Object.entries(CONNECTOR_KEYS).map(([id, keys]) => ({ id, configured: keys.length > 0 && keys.every((key) => loaded(env[key])) })),
    switches: { buildiumLive: switches.buildiumLive },
  };
}
