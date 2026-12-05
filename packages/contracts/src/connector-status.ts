import { z } from 'zod';

/**
 * Which connectors Pactlab can connect today (T-214j): `GET /v1/public/connectors/status`, read by the marketing
 * site's build and the app's Collect step. For each connector whose live access waits on a key of Pactlab's, only
 * whether that key is loaded; for switch-gated ones, the switch. Never a secret's value, id, name or ARN: the
 * strict schema refuses anything more, and a test holds the endpoint to it.
 */
export const publicConnectorStatusSchema = z.strictObject({
  connectors: z.array(z.strictObject({ id: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/), configured: z.boolean() })).max(100),
  switches: z.strictObject({ buildiumLive: z.boolean() }),
});
export type PublicConnectorStatus = z.infer<typeof publicConnectorStatusSchema>;

/** The connector ids whose key is loaded. */
export const configuredConnectors = (status: PublicConnectorStatus): ReadonlySet<string> => new Set(status.connectors.filter((entry) => entry.configured).map((entry) => entry.id));
