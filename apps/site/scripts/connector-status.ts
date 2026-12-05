import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchConnectorStatus } from '../lib/connector-status';

/**
 * Every site build (T-214j): read which connectors are live into lib/connector-status.json before `next build`.
 *
 * - `SITE_CONNECTOR_STATUS_URL`, else `<NEXT_PUBLIC_APP_URL>/v1/public/connectors/status`: read the app's answer there.
 *   Unreachable (the app not deployed yet) or wrong: the static gate, with a warning. Never fails the build.
 * - `SITE_CONNECTOR_STATUS=static`, or no app address (a local build): the static gate, said so in the log.
 */
const out = join(dirname(fileURLToPath(import.meta.url)), '../lib/connector-status.json');
const env = process.env;
const blank = (value: string | undefined) => (value?.trim() ? value.trim() : undefined);
const appUrl = blank(env['NEXT_PUBLIC_APP_URL']);
const url = env['SITE_CONNECTOR_STATUS'] === 'static' ? undefined : (blank(env['SITE_CONNECTOR_STATUS_URL']) ?? (appUrl ? new URL('/v1/public/connectors/status', appUrl).toString() : undefined));

const { stored, warning } = await fetchConnectorStatus(url);
if (warning) process.stderr.write(`Warning: ${warning}\n`);
const live = stored.status?.connectors.filter((entry) => entry.configured).map((entry) => entry.id) ?? [];
process.stdout.write(stored.status ? `connector status: live keys for ${live.join(', ') || 'none'} from ${stored.source}\n` : 'connector status: the static gate (no app address, the app unreachable, or SITE_CONNECTOR_STATUS=static)\n');
await writeFile(out, `${JSON.stringify(stored, null, 2)}\n`);
