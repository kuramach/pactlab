import { resellerApplicationSchema } from '@pactlab/contracts';
import { NextResponse, type NextRequest } from 'next/server';
import { publicEnv } from '../../../lib/env';

/**
 * The marketing site's partner application form posts here (T-093 Part 4): the static site cannot call the
 * API itself (its CSP allows only its own origin). The application is forwarded as is and the visitor is
 * sent back to the page they came from, only if that page is Pactlab's site; the answer never says
 * whether it was stored.
 */
const SITE = /^https:\/\/([a-z0-9-]+\.)*pactlab\.ai$|^http:\/\/localhost:\d{2,5}$/;

function backTo(request: NextRequest): URL {
  const referer = request.headers.get('referer');
  let origin = 'https://pactlab.ai';
  let path = '/resellers/';
  try {
    if (referer) {
      const from = new URL(referer);
      if (SITE.test(from.origin)) {
        origin = from.origin;
        if (/^\/((de|fr|ja)\/)?resellers\/?$/.test(from.pathname)) path = from.pathname;
      }
    }
  } catch {
    // An unreadable referer: back to the English page.
  }
  const url = new URL(path, origin);
  url.searchParams.set('applied', '1');
  url.hash = 'apply';
  return url;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const form = await request.formData();
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === 'string' ? value : undefined;
  };
  const parsed = resellerApplicationSchema.safeParse({
    firmName: text('firmName'),
    contactName: text('contactName'),
    email: text('email'),
    website: text('website') ?? null,
    partnerType: text('partnerType'),
    country: text('country'),
    language: text('language'),
    payoutCountry: text('payoutCountry'),
    message: text('message') ?? '',
    ...(text('website2') ? { website2: text('website2') } : {}),
  });
  if (parsed.success) {
    const forwarded = request.headers.get('x-forwarded-for');
    // silent-ok: the visitor's answer is the same either way; a failure is logged by the API side.
    await fetch(new URL('/v1/public/resellers/applications', publicEnv().NEXT_PUBLIC_API_ORIGIN), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(forwarded ? { 'x-forwarded-for': forwarded } : {}) },
      body: JSON.stringify(parsed.data),
      cache: 'no-store',
    }).catch(() => null);
  }
  return NextResponse.redirect(backTo(request), 303);
}
