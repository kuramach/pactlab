import { organizationAccessToken } from '../../../../../lib/auth0';
import { publicEnv } from '../../../../../lib/env';

const ASSETS = new Set(['pactlab-logo.png', 'pactlab-icon.png']);

/** A co-marketing kit file (T-191): the API serves it only while the reseller is certified. */
export async function GET(_request: Request, { params }: { params: Promise<{ asset: string }> }): Promise<Response> {
  const { asset } = await params;
  if (!ASSETS.has(asset)) return new Response(null, { status: 404 });
  const token = await organizationAccessToken();
  if (!token) return new Response(null, { status: 401 });
  const upstream = await fetch(new URL(`/v1/reseller/certification/kit/${asset}`, publicEnv().NEXT_PUBLIC_API_ORIGIN), { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' });
  if (!upstream.ok) return new Response(null, { status: upstream.status === 403 ? 403 : 404 });
  return new Response(await upstream.arrayBuffer(), {
    headers: { 'content-type': 'image/png', 'content-disposition': `attachment; filename="${asset}"`, 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
  });
}
