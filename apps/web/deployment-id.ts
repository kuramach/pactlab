import { existsSync, readFileSync } from 'node:fs';

/**
 * Next.js `deploymentId` (T-205, ADR 0079): the commit the web image was built from. The deploy writes it to
 * `apps/web/.deployment-id` before the image build (the Dockerfile copies the source in, and passes no build
 * arguments for it); `NEXT_DEPLOYMENT_ID` also works. Absent or malformed: no deployment id (local builds).
 */
export function readDeploymentId(file: URL, env: Readonly<Record<string, string | undefined>> = process.env): string | undefined {
  const fromEnv = env['NEXT_DEPLOYMENT_ID']?.trim();
  const value = fromEnv || (existsSync(file) ? readFileSync(file, 'utf8').trim() : '');
  return /^[A-Za-z0-9._-]{1,64}$/.test(value) ? value : undefined;
}
