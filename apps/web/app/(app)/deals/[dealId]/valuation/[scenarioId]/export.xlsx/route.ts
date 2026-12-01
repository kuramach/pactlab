import { isUuid } from '@pactlab/domain';
import { organizationAccessToken } from '../../../../../../../lib/auth0';
import { publicEnv } from '../../../../../../../lib/env';

/** A scenario's latest run as an Excel workbook (T-208). The API builds and audits it; the browser never holds the API token. */
export async function GET(_request: Request, { params }: { params: Promise<{ dealId: string; scenarioId: string }> }): Promise<Response> {
  const { dealId, scenarioId } = await params;
  if (!isUuid(dealId) || !isUuid(scenarioId)) return new Response(null, { status: 404 });
  const token = await organizationAccessToken();
  if (!token) return new Response(null, { status: 401 });
  const upstream = await fetch(new URL(`/v1/deals/${dealId}/valuation/scenarios/${scenarioId}/export.xlsx`, publicEnv().NEXT_PUBLIC_API_ORIGIN), { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' });
  if (!upstream.ok) return new Response(null, { status: upstream.status === 403 ? 403 : upstream.status === 422 ? 422 : 404 });
  return new Response(await upstream.arrayBuffer(), {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': upstream.headers.get('content-disposition') ?? 'attachment; filename="Scenario.xlsx"',
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
}
