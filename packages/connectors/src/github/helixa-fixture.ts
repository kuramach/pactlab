import { createHash } from 'node:crypto';
import type { CommitMetadata, ContributorIdentity } from '@pactlab/domain';
import type { GitHubFixtureRepository } from './fixture-data';

/**
 * The AI-first biotech demo's repository (T-199): `helixa/discovery-platform`, recorded once by
 * scripts/demo-data/generate.py as `pharma-biotech/<CUR>/ai-platform/repository-snapshot.json` and replayed here
 * through the same GitHub fixture adapter every Software & SaaS demo uses. Commit metadata only — pseudonymous
 * authors, paths and counts; no source code, sequences, structures or compounds. The plan below is the
 * generator's, and the pharma-platform acceptance test checks the two agree commit for commit.
 */
export const HELIXA_REPOSITORY = 'helixa/discovery-platform';
const MONTHS = Array.from({ length: 21 }, (_, index) => `${2025 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`);
/** (author, top-level area, commits): ml-eng-01 alone maintains models/ and writes most of the code. */
const PLAN: readonly (readonly [string, string, number])[] = [
  ['ml-eng-01', 'models', 126],
  ['ml-eng-01', 'pipelines', 42],
  ['ml-eng-02', 'pipelines', 21],
  ['ml-eng-02', 'data', 11],
  ['ml-eng-02', 'infra', 4],
  ['sw-eng-01', 'api', 16],
  ['sw-eng-01', 'web', 8],
  ['sw-eng-02', 'web', 16],
  ['sw-eng-02', 'api', 8],
  ['sw-eng-03', 'infra', 12],
  ['sw-eng-03', 'data', 11],
];

let built: GitHubFixtureRepository | null = null;

/** The recorded repository, built the first time it is read. */
export function helixaRepository(): GitHubFixtureRepository {
  if (built) return built;
  const authors = [...new Set(PLAN.map(([author]) => author))].sort();
  const commits: CommitMetadata[] = PLAN.flatMap(([author, area, count]) =>
    Array.from({ length: count }, (_, i): CommitMetadata => {
      const month = MONTHS[Math.floor((i * MONTHS.length) / count)] as string;
      const at = `${month}-${String(1 + ((i * 7 + authors.indexOf(author) * 3) % 27)).padStart(2, '0')}T10:00:00.000Z`;
      return {
        sha: createHash('sha1').update(`${HELIXA_REPOSITORY}:${author}:${area}:${i}`).digest('hex'),
        authorIdentity: author,
        authorName: null,
        authoredAt: at,
        committedAt: at,
        additions: 10 + ((i * 7) % 40),
        deletions: (i * 3) % 15,
        paths: [`${area}/module_${i % 4}.py`],
        message: `Update ${area} (synthetic)`,
      };
    }),
  ).sort((a, b) => b.authoredAt.localeCompare(a.authoredAt) || (a.sha < b.sha ? -1 : a.sha > b.sha ? 1 : 0));
  const identityMap: ContributorIdentity[] = authors.map((identity) => ({ identity, status: 'CURRENT', departedOn: null }));
  built = { repository: HELIXA_REPOSITORY, defaultBranch: 'main', grantedPermissions: ['metadata:read', 'contents:read', 'pull_requests:read', 'checks:read'], commits, identityMap, pullRequests: [], reviews: {}, checks: {} };
  return built;
}
