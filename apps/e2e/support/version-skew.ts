import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { dirname, join, relative, resolve } from 'node:path';
import { expect } from '@playwright/test';
import { API_ORIGIN, API_PORT, REPO, serverEnv, WEB_ORIGIN, WEB_PORT } from './env';

/**
 * Version skew in the browser (T-205b, ADR 0079): the web built twice with different deployment ids,
 * A then B, served in turn on one port, the way a deploy replaces the running release.
 *
 * The builds run on a copy of `apps/web` (`apps/e2e/.skew/web`), so the suite's own web server keeps
 * its `.next`. B's `/_next/static` carries A's files the way `scripts/carry-web-static.sh` does: the new
 * build's own files win. The skew web talks to the API through a small proxy that reports the release
 * on `/health`, so a test can make a new release appear without touching the API.
 */
export const SKEW_WEB_PORT = Number(process.env['E2E_SKEW_WEB_PORT'] ?? WEB_PORT + 1);
export const SKEW_API_PORT = Number(process.env['E2E_SKEW_API_PORT'] ?? API_PORT + 1);
export const SKEW_WEB_ORIGIN = `http://localhost:${SKEW_WEB_PORT}`;
const SKEW_API_ORIGIN = `http://localhost:${SKEW_API_PORT}`;

export const BUILDS = { A: 'e2e-skew-a', B: 'e2e-skew-b' } as const;
export type Build = keyof typeof BUILDS;

const ROOT = resolve(import.meta.dirname, '../.skew');
const APP = join(ROOT, 'web');
const SOURCE = join(REPO, 'apps/web');
const builtDir = (build: Build) => join(ROOT, `next-${build.toLowerCase()}`);

/** The copy sits one folder deeper than apps/web: the three paths that reach outside the app get one more `../`. */
const DEEPER: ReadonlyArray<readonly [file: string, from: string, to: string]> = [
  ['tsconfig.json', '"../../tsconfig.base.json"', '"../../../../tsconfig.base.json"'],
  ['app/globals.css', "'../../../packages/ui/src'", "'../../../../../packages/ui/src'"],
  ['next.config.ts', "'../../.env'", "'../../../../.env'"],
];

function webEnv(build: Build): Record<string, string> {
  return {
    ...serverEnv(),
    NEXT_DEPLOYMENT_ID: BUILDS[build],
    NEXT_PUBLIC_API_ORIGIN: SKEW_API_ORIGIN,
    APP_BASE_URL: SKEW_WEB_ORIGIN,
    APP_WEB_ORIGIN: SKEW_WEB_ORIGIN,
  };
}

function nextBin(): string {
  return join(dirname(spawnSync(process.execPath, ['-p', "require.resolve('next/package.json')"], { cwd: SOURCE, encoding: 'utf8' }).stdout.trim()), 'dist/bin/next');
}

function filesIn(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)));
}

/** Copy the web app, build it as A and as B, and carry A's page files into B. */
export function buildBoth(): void {
  rmSync(ROOT, { recursive: true, force: true });
  mkdirSync(ROOT, { recursive: true });
  cpSync(SOURCE, APP, { recursive: true, filter: (path) => !/\/(node_modules|\.next|\.deployment-id)$/.test(path) });
  symlinkSync(relative(APP, join(SOURCE, 'node_modules')), join(APP, 'node_modules'));
  for (const [file, from, to] of DEEPER) {
    const path = join(APP, file);
    const text = readFileSync(path, 'utf8');
    if (!text.includes(from)) throw new Error(`apps/web/${file} no longer has ${from}: update DEEPER in support/version-skew.ts`);
    writeFileSync(path, text.replace(from, to));
  }
  const next = nextBin();
  for (const build of ['A', 'B'] as const) {
    const result = spawnSync(process.execPath, [next, 'build'], { cwd: APP, env: webEnv(build), encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`next build (${build}) failed:\n${(result.stdout + result.stderr).slice(-4000)}`);
    renameSync(join(APP, '.next'), builtDir(build));
  }
  // scripts/carry-web-static.sh: every file of A's that B does not have.
  const [fromA, intoB] = [join(builtDir('A'), 'static'), join(builtDir('B'), 'static')];
  for (const file of filesIn(fromA)) {
    if (existsSync(join(intoB, file))) continue;
    mkdirSync(dirname(join(intoB, file)), { recursive: true });
    copyFileSync(join(fromA, file), join(intoB, file));
  }
}

/** One port, one release at a time. */
export class SkewServer {
  private child: ChildProcess | null = null;
  private serving: Build | null = null;

  /** Stop what runs, put the build in place and start it; resolves when it answers. */
  async serve(build: Build): Promise<void> {
    await this.stop();
    renameSync(builtDir(build), join(APP, '.next'));
    this.serving = build;
    // A fresh server: no release (or anything else) fetched by an earlier one, or at build time.
    rmSync(join(APP, '.next/cache/fetch-cache'), { recursive: true, force: true });
    this.child = spawn(process.execPath, [nextBin(), 'start', '--port', String(SKEW_WEB_PORT)], { cwd: APP, env: webEnv(build), stdio: 'ignore', detached: true });
    await expect
      .poll(async () => (await fetch(`${SKEW_WEB_ORIGIN}/login`).catch(() => null))?.status ?? 0, { message: `the web (${build}) to answer`, timeout: 60_000 })
      .toBe(200);
  }

  async stop(): Promise<void> {
    const child = this.child;
    if (child?.pid && child.exitCode === null) {
      const exited = new Promise((done) => child.once('exit', done));
      process.kill(-child.pid, 'SIGTERM');
      await exited;
    }
    this.child = null;
    if (this.serving) renameSync(join(APP, '.next'), builtDir(this.serving));
    this.serving = null;
  }

  /** Stop, and remove the copy and its builds. */
  async close(): Promise<void> {
    await this.stop();
    rmSync(ROOT, { recursive: true, force: true });
  }
}

/**
 * The API as the skew web sees it: everything forwarded, except `/health`, which reports the release
 * the test sets. The browser's calls come from the skew origin, so CORS is answered for it.
 */
export class ReleaseProxy {
  sha = 'e2e0release01';
  private server: Server | null = null;

  async start(): Promise<void> {
    const target = new URL(API_ORIGIN);
    this.server = createServer((incoming, outgoing) => {
      if (incoming.method === 'GET' && new URL(incoming.url ?? '/', SKEW_API_ORIGIN).pathname === '/health') {
        outgoing.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': SKEW_WEB_ORIGIN });
        outgoing.end(JSON.stringify({ status: 'ok', service: 'api', version: null, sha: this.sha }));
        return;
      }
      const headers = { ...incoming.headers, host: target.host, ...(incoming.headers.origin ? { origin: WEB_ORIGIN } : {}) };
      const forward = request({ host: target.hostname, port: target.port, method: incoming.method, path: incoming.url, headers }, (answer) => {
        const back = { ...answer.headers };
        if (back['access-control-allow-origin']) back['access-control-allow-origin'] = SKEW_WEB_ORIGIN;
        outgoing.writeHead(answer.statusCode ?? 502, back);
        answer.pipe(outgoing);
      });
      forward.on('error', () => outgoing.writeHead(502).end());
      incoming.pipe(forward);
    });
    const server = this.server;
    await new Promise<void>((done) => server.listen(SKEW_API_PORT, done));
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (server) await new Promise((done) => server.close(done));
  }
}
