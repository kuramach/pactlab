import { isUuid } from '@pactlab/domain';
import { organizationAccessToken } from '../../../../../../lib/auth0';
import { publicEnv } from '../../../../../../lib/env';

/** The justification pack's PDF (T-196), for the seller's own side. The browser never holds the API token. */
export async function GET(_request: Request, { params }: { params: Promise<{ dealId: string }> }): Promise<Response> {
  const { dealId } = await params;
  if (!isUuid(dealId)) return new Response(null, { status: 404 });
  const token = await organizationAccessToken();
  if (!token) return new Response(null, { status: 401 });
  const upstream = await fetch(new URL(`/v1/deals/${dealId}/seller/pack/export`, publicEnv().NEXT_PUBLIC_API_ORIGIN), { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' });
  if (!upstream.ok) return new Response(null, { status: upstream.status === 403 ? 403 : 404 });
  return new Response(await upstream.arrayBuffer(), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': upstream.headers.get('content-disposition') ?? 'attachment; filename="justification-pack.pdf"',
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
}
