import { lineCallbackSchema, type LineCallbackView } from '@pactlab/contracts';
import { NextResponse, type NextRequest } from 'next/server';
import { apiSend } from '../../../deals/_lib/api';

/**
 * LINE Login comes back here (T-182): the Login channel's registered callback URL. The code and state
 * go to the API, server-side; the browser goes back to the profile with the outcome only, never the
 * LINE user id. LINE sends `error` instead of a code when the person cancels.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const back = (query: string) => NextResponse.redirect(new URL(`/settings/profile?${query}#line`, request.nextUrl.origin));
  const parsed = lineCallbackSchema.safeParse({ code: request.nextUrl.searchParams.get('code') ?? undefined, state: request.nextUrl.searchParams.get('state') ?? undefined });
  if (!parsed.success) return back(`error=${request.nextUrl.searchParams.has('error') ? 'LINE_CANCELLED' : 'LINE_LOGIN_FAILED'}`);
  const result = await apiSend<LineCallbackView>('POST', '/v1/me/contact/line/callback', parsed.data);
  if (result.kind === 'signed-out') return NextResponse.redirect(new URL('/login', request.nextUrl.origin));
  if (result.kind !== 'ok') return back(`error=${'code' in result && result.code ? result.code : 'LINE_LOGIN_FAILED'}`);
  return back(result.data.status === 'LINKED' ? 'done=line-connected' : 'done=line-add-friend');
}
