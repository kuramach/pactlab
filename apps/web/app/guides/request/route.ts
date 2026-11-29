import { leadRequestSchema } from '@pactlab/contracts';
import { NextResponse, type NextRequest } from 'next/server';
import { publicEnv } from '../../../lib/env';

/**
 * The website's guide form posts here (T-088): the static site cannot call the API itself (its CSP allows
 * only its own origin). The request is forwarded with the visitor's client address (the API rate-limits on
 * it) and the visitor lands on "check your email"; the answer never says whether an address was known.
 */
const SITE = /^https:\/\/([a-z0-9-]+\.)*pactlab\.ai$|^http:\/\/localhost:\d{2,5}$/;
const IP_LIKE = /^[0-9a-fA-F:.]{2,45}$/;

/** The website page the form was on, only if it is Pactlab's site (the "back" link). */
function sourcePage(request: NextRequest): { origin: string; path: string } | null {
  try {
    const referer = request.headers.get('referer');
    if (!referer) return null;
    const from = new URL(referer);
    return SITE.test(from.origin) && /^\/for\/[a-z-]+\/?$/.test(from.pathname) ? { origin: from.origin, path: from.pathname } : null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const form = await request.formData();
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === 'string' ? value : undefined;
  };
  const source = sourcePage(request);
  const done = (state: string) => {
    const url = new URL('/guides/check-email', request.url);
    if (state !== 'sent') url.searchParams.set('state', state);
    if (source) url.searchParams.set('back', `${source.origin}${source.path}`);
    return NextResponse.redirect(url, 303);
  };
  const parsed = leadRequestSchema.safeParse({
    email: text('email'),
    name: text('name') ?? null,
    segment: text('segment'),
    magnet: text('magnet'),
    sourcePath: source?.path.replace(/\/$/, '') ?? null,
    ...(text('website') ? { website: text('website') } : {}),
  });
  if (!parsed.success) return done('invalid');
  const clientIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const response = await fetch(new URL('/v1/leads', publicEnv().NEXT_PUBLIC_API_ORIGIN), {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(clientIp && IP_LIKE.test(clientIp) ? { 'x-pactlab-client-ip': clientIp } : {}) },
    body: JSON.stringify(parsed.data),
    cache: 'no-store',
  }).catch(() => null);
  // handled: each outcome lands on a page that says what happened (sent, not open yet, or try again).
  if (response?.status === 202) return done('sent');
  const code = response ? (((await response.json().catch(() => null)) as { code?: string } | null)?.code ?? null) : null;
  return done(code === 'MARKETING_OFF' ? 'closed' : 'retry');
}
