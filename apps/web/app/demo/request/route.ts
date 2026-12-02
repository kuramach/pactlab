import { demoRequestSchema } from '@pactlab/contracts';
import { NextResponse, type NextRequest } from 'next/server';
import { publicEnv } from '../../../lib/env';

/**
 * The website's Book a demo form posts here (T-214g): the static site cannot call the API itself (its CSP
 * allows only its own origin). The request is forwarded with the visitor's client address (the API
 * rate-limits on it) and the visitor goes back to the page they came from, only if it is Pactlab's site, with
 * `?sent=1` (received), `?sent=check` (a field to fix) or `?sent=retry` (Pactlab could not be reached).
 */
const SITE = /^https:\/\/([a-z0-9-]+\.)*pactlab\.ai$|^http:\/\/localhost:\d{2,5}$/;
const DEMO_PAGE = /^\/((de|fr|ja)\/)?demo\/?$/;
const IP_LIKE = /^[0-9a-fA-F:.]{2,45}$/;

function backTo(request: NextRequest, outcome: '1' | 'check' | 'retry'): URL {
  let origin = 'https://pactlab.ai';
  let path = '/demo/';
  try {
    const referer = request.headers.get('referer');
    if (referer) {
      const from = new URL(referer);
      if (SITE.test(from.origin)) {
        origin = from.origin;
        if (DEMO_PAGE.test(from.pathname)) path = from.pathname;
      }
    }
  } catch {
    // An unreadable referer: back to the English page.
  }
  const url = new URL(path, origin);
  url.searchParams.set('sent', outcome);
  url.hash = 'book';
  return url;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const form = await request.formData();
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === 'string' ? value : undefined;
  };
  const parsed = demoRequestSchema.safeParse({
    email: text('email'),
    name: text('name'),
    company: text('company'),
    role: text('role'),
    industry: text('industry') ?? null,
    note: text('note') ?? null,
    locale: text('locale') ?? 'en',
    ...(text('website') ? { website: text('website') } : {}),
  });
  if (!parsed.success) return NextResponse.redirect(backTo(request, 'check'), 303);
  const clientIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const response = await fetch(new URL('/v1/demo-requests', publicEnv().NEXT_PUBLIC_API_ORIGIN), {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(clientIp && IP_LIKE.test(clientIp) ? { 'x-pactlab-client-ip': clientIp } : {}) },
    body: JSON.stringify(parsed.data),
    cache: 'no-store',
  }).catch(() => null);
  // handled: each outcome lands back on the form, which says what happened (received, or try again).
  return NextResponse.redirect(backTo(request, response?.status === 202 ? '1' : 'retry'), 303);
}
