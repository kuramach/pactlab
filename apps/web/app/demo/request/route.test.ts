import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const form = (fields: Record<string, string>) => {
  const body = new URLSearchParams(fields);
  return body.toString();
};

const post = (fields: Record<string, string>, referer = 'https://pactlab.ai/de/demo/') =>
  POST(new NextRequest('https://app.pactlab.ai/demo/request', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', referer, 'x-forwarded-for': '203.0.113.7, 10.0.0.1' },
    body: form(fields),
  }));

const valid = { email: 'Visitor@Example.TEST', name: 'Synthetic Visitor', company: 'Synthetic Capital', role: 'SELLING', industry: 'hotels', note: '', locale: 'de' };

/** T-214g: the Book a demo form's hop through the app. */
describe('POST /demo/request', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_APP_ENV', 'test');
    vi.stubEnv('NEXT_PUBLIC_API_ORIGIN', 'https://api.pactlab.test');
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('forwards the five fields with the client address and sends the visitor back to the page they came from', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ status: 'RECEIVED' }), { status: 202 }));
    const response = await post(valid);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('https://pactlab.ai/de/demo/?sent=1#book');
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe('https://api.pactlab.test/v1/demo-requests');
    expect((init.headers as Record<string, string>)['x-pactlab-client-ip']).toBe('203.0.113.7');
    expect(JSON.parse(String(init.body))).toEqual({ email: 'visitor@example.test', name: 'Synthetic Visitor', company: 'Synthetic Capital', role: 'SELLING', industry: 'hotels', note: null, locale: 'de' });
  });

  it('asks to check the form without calling the API when a field is wrong', async () => {
    const response = await post({ ...valid, email: 'not-an-address' });
    expect(response.headers.get('location')).toBe('https://pactlab.ai/de/demo/?sent=check#book');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says to try again when Pactlab cannot be reached', async () => {
    fetchMock.mockRejectedValue(new Error('down'));
    expect((await post(valid)).headers.get('location')).toBe('https://pactlab.ai/de/demo/?sent=retry#book');
  });

  it('never sends the visitor anywhere but Pactlab’s own demo page', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 202 }));
    expect((await post(valid, 'https://evil.example/demo/')).headers.get('location')).toBe('https://pactlab.ai/demo/?sent=1#book');
    expect((await post(valid, 'https://pactlab.ai/pricing/')).headers.get('location')).toBe('https://pactlab.ai/demo/?sent=1#book');
  });
});
