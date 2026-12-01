/** The pact a signed Xero state or choice names, read without trusting it: the API checks the signature (T-200j). */
export function dealOfSigned(signed: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(signed.split('.')[0] ?? '', 'base64url').toString('utf8')) as { d?: unknown };
    return typeof payload.d === 'string' && /^[0-9a-f-]{36}$/i.test(payload.d) ? payload.d : null;
  } catch {
    return null;
  }
}
