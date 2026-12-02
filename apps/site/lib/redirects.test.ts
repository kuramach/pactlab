import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { edgeLocaleConfig, LOCALES, localeHref, splitLocale } from './i18n/locales';
import { MOVED_PAGES, redirectMap } from './redirects';
import { SITE_ROUTES } from './seo';

type EdgeRequest = { uri: string; method: string; headers: Record<string, { value: string }>; cookies: Record<string, { value: string }>; querystring: Record<string, { value: string }> };
type EdgeResponse = { statusCode: number; headers: Record<string, { value: string }> };

/** The CloudFront Function the site stack deploys, with this build's /locales.json, exactly as the edge runs it. */
const FUNCTION = readFileSync(join(import.meta.dirname, '../../../infra/cdk/functions/site-viewer-request.js'), 'utf8');
const edge = new Function(`var LOCALES = ${JSON.stringify({ ...edgeLocaleConfig(), redirects: redirectMap() })};\n${FUNCTION}; return handler;`)() as (event: {
  request: EdgeRequest;
}) => EdgeRequest | EdgeResponse;
const visit = (uri: string) => edge({ request: { uri, method: 'GET', headers: {}, cookies: {}, querystring: {} } });

/** A site path with the trailing slash the export serves, as a page in this build (any language). */
const isPage = (location: string) => {
  const { locale, path } = splitLocale(location);
  return SITE_ROUTES.includes(path) && localeHref(locale, path).replace(/\/?$/, '/') === (location === '/' ? '/' : location);
};

describe('moved pages (T-214b)', () => {
  it('are no longer pages, and their new homes are', () => {
    for (const [from, to] of Object.entries(MOVED_PAGES)) {
      expect(SITE_ROUTES, from).not.toContain(from);
      expect(SITE_ROUTES, to).toContain(to);
    }
  });

  it('answer a permanent 301 from every old address, in every language, to a page that exists', () => {
    for (const from of Object.keys(MOVED_PAGES)) {
      for (const locale of LOCALES) {
        const old = locale === 'en' ? from : `/${locale}${from}`;
        for (const uri of [old, `${old}/`]) {
          const result = visit(uri);
          expect('statusCode' in result ? result.statusCode : 200, uri).toBe(301);
          const location = (result as EdgeResponse).headers['location']?.value ?? '';
          expect(isPage(location), `${uri} -> ${location}`).toBe(true);
          // The new address is served as a page, never redirected again.
          expect('statusCode' in visit(location), location).toBe(false);
        }
      }
    }
  });

  it('keep the language where the page is translated', () => {
    expect(redirectMap()['/de/how-it-works']).toBe('/de/product/');
    expect(redirectMap()['/ja/about/vision']).toBe('/ja/about/');
    expect(redirectMap()['/fr/trust']).toBe('/fr/security/');
    expect(redirectMap()['/pilot']).toBe('/demo/');
  });

  it('are linked from nowhere on the site', () => {
    const sources: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && !name.endsWith('.test.ts') && name !== 'redirects.ts') sources.push(path);
      }
    };
    for (const dir of ['app', 'components', 'views', 'lib', 'messages']) walk(join(import.meta.dirname, '..', dir));
    for (const file of sources) {
      const text = readFileSync(file, 'utf8');
      for (const from of Object.keys(MOVED_PAGES)) expect(text, `${file} links ${from}`).not.toMatch(new RegExp(`['"\`(]${from.replace(/\//g, '\\/')}/?['"\`)#?]`));
    }
  });
});
