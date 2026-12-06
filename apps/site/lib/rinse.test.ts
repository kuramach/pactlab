import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { latestByPlatform, loadRinseReleases, parseReleaseFeed } from './rinse';

const sha = 'a'.repeat(64);
const asset = (platform: string, extra: object = {}) => ({ platform, url: `https://downloads.example.test/${platform}`, sha256: sha, signed: true, ...extra });
const release = (version: string, platforms: string[]) => ({ version, publishedAt: '2027-01-20T10:00:00.000Z', notes: ['Fixed a thing.'], assets: platforms.map((platform) => asset(platform)) });
const feed = (releases: object[]) => ({ schema: 'pactlab-rinse-releases', version: 1, releases });

describe('Rinse release feed (T-178c)', () => {
  it('orders releases newest first and keeps the first of a repeated version', () => {
    const parsed = parseReleaseFeed(feed([release('0.9.0', ['linux-x64']), release('0.10.0', ['linux-x64']), release('0.10.0', ['windows-x64'])]));
    expect(parsed?.map((entry) => entry.version)).toEqual(['0.10.0', '0.9.0']);
    expect(parsed?.[0]?.assets[0]?.platform).toBe('linux-x64');
  });

  it('refuses a feed that is not the schema: bad digest, plain-http link, unknown field, wrong version', () => {
    expect(parseReleaseFeed(feed([{ ...release('1.0.0', ['linux-x64']), assets: [asset('linux-x64', { sha256: 'abc' })] }]))).toBeNull();
    expect(parseReleaseFeed(feed([{ ...release('1.0.0', ['linux-x64']), assets: [asset('linux-x64', { url: 'http://example.test/x' })] }]))).toBeNull();
    expect(parseReleaseFeed(feed([{ ...release('1.0.0', ['linux-x64']), extra: 1 }]))).toBeNull();
    expect(parseReleaseFeed({ ...feed([]), version: 2 })).toBeNull();
    expect(parseReleaseFeed(null)).toBeNull();
    expect(parseReleaseFeed(feed([]))).toEqual([]);
  });

  it('offers each platform its newest installer, falling back to an older release', () => {
    const latest = latestByPlatform(parseReleaseFeed(feed([release('1.1.0', ['macos-arm64', 'windows-x64']), release('1.0.0', ['macos-arm64', 'macos-x64', 'linux-x64'])]))!);
    expect(latest['macos-arm64']?.release.version).toBe('1.1.0');
    expect(latest['linux-x64']?.release.version).toBe('1.0.0');
    expect(Object.keys(latest).sort()).toEqual(['linux-x64', 'macos-arm64', 'macos-x64', 'windows-x64']);
  });

  it('reads nothing without a feed address and nothing from a failing or malformed feed', async () => {
    expect(await loadRinseReleases('')).toEqual([]);
    expect(await loadRinseReleases('https://feed.test/', async () => new Response('nope', { status: 500 }))).toEqual([]);
    expect(await loadRinseReleases('https://feed.test/', async () => new Response('{"x":1}'))).toEqual([]);
    expect(await loadRinseReleases('https://feed.test/', async () => Promise.reject(new Error('offline')))).toEqual([]);
    const ok = await loadRinseReleases('https://feed.test/', async () => new Response(JSON.stringify(feed([release('1.0.0', ['linux-x64'])]))));
    expect(ok).toHaveLength(1);
  });
});

describe('Rinse identity assets (T-211)', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
  const png = (file: string) => readFileSync(join(root, file));

  it('ships the lockups and mark as outlined, transparent SVGs in docs/brand', () => {
    for (const name of ['rinse-mark', 'rinse-mark-compact', 'rinse-app-icon', 'rinse-logo-horizontal', 'rinse-logo-stacked']) {
      const svg = readFileSync(join(root, `docs/brand/${name}.svg`), 'utf8');
      expect(svg).toContain('<svg');
      expect(svg).not.toContain('<text');
      expect(svg).not.toContain('font-family');
    }
  });

  it('exports the Tauri icon set, listed in the bundle config, at the sizes it names', () => {
    const config = JSON.parse(readFileSync(join(root, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8')) as { bundle: { icon: string[] } };
    const sizeOf = (file: string) => png(`apps/desktop/src-tauri/${file}`).readUInt32BE(16);
    expect(config.bundle.icon).toEqual(['icons/32x32.png', 'icons/128x128.png', 'icons/128x128@2x.png', 'icons/icon.icns', 'icons/icon.ico']);
    expect([sizeOf('icons/32x32.png'), sizeOf('icons/128x128.png'), sizeOf('icons/128x128@2x.png')]).toEqual([32, 128, 256]);
    expect(png('apps/desktop/src-tauri/icons/icon.icns').subarray(0, 4).toString('ascii')).toBe('icns');
    expect(png('apps/desktop/src-tauri/icons/icon.ico').readUInt16LE(2)).toBe(1);
  });

  it('gives the /rinse page favicons at 16, 32 and 48 px', () => {
    for (const size of [16, 32, 48]) expect(png(`apps/site/public/brand/rinse-favicon-${size}.png`).readUInt32BE(16)).toBe(size);
  });
});
