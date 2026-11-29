import { organizationAccessToken } from '../../../lib/auth0';
import { publicEnv } from '../../../lib/env';

/**
 * The confirmed leads as CSV (T-088), for the pipeline table. The API checks the caller is an operator and
 * audits the export; the browser never holds the API token.
 */
export async function GET(): Promise<Response> {
  const token = await organizationAccessToken();
  if (!token) return new Response(null, { status: 401 });
  const upstream = await fetch(new URL('/v1/admin/leads/export.csv', publicEnv().NEXT_PUBLIC_API_ORIGIN), {
    headers: { authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!upstream.ok) return new Response(null, { status: upstream.status === 403 ? 403 : 502 });
  return new Response(await upstream.text(), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="pactlab-leads.csv"',
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
}
