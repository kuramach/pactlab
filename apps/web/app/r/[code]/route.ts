import { NextResponse, type NextRequest } from 'next/server';
import { publicEnv } from '../../../lib/env';

/**
 * A reseller's referral link (T-093 Part 1): it carries the same tag as their code. The code is kept in a
 * cookie for 30 days and pre-filled on the billing page, where the customer's organization enters it;
 * nothing is tagged by visiting a link alone. T-191: the link resolves only while its reseller is
 * certified; otherwise it leads to sign-up carrying nothing (and the attribution path refuses the code too).
 */
const PARTNER_COOKIE = 'pactlab_partner';
const CODE = /^[A-Z0-9]{3,12}-[A-Z0-9]{4}$/;

async function active(code: string): Promise<boolean> {
  try {
    const response = await fetch(new URL(`/v1/public/reseller-codes/${code}`, publicEnv().NEXT_PUBLIC_API_ORIGIN), { cache: 'no-store' });
    return response.ok && ((await response.json()) as { active?: unknown }).active === true;
  } catch {
    // silent-ok: the visitor still reaches sign-up; an unchecked code is simply not carried.
    return false;
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }): Promise<NextResponse> {
  const { code } = await params;
  const upper = code.toUpperCase();
  const response = NextResponse.redirect(new URL('/signup', request.url));
  if (CODE.test(upper) && (await active(upper))) response.cookies.set(PARTNER_COOKIE, upper, { httpOnly: true, sameSite: 'lax', secure: request.nextUrl.protocol === 'https:', maxAge: 30 * 86_400, path: '/' });
  return response;
}
