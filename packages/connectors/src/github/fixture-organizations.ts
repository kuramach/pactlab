import { createHash } from 'node:crypto';
import type { CommitMetadata, ContributorIdentity } from '@pactlab/domain';
import type { GitHubFixtureRepository } from './fixture-data';
import { SCALECO_REPOSITORY, scalecoIdentity, scalecoName } from './scale-fixture';
import { GitHubAdapterError, MAX_SELECTED_REPOSITORIES, type RepositorySelection } from './types';

/**
 * Synthetic GitHub accounts with many repositories (T-056), read through the
 * same adapter contract as one repository. Deterministic (no Math.random),
 * generated on first read; invented people, no source contents.
 *
 * - `twinco`: three repositories, one person in two of them, and `twinco/vault`
 *   whose installation grants metadata only, so its sync fails while the others finish.
 * - `scaleco`: ScaleCo's monorepo (T-055) plus ten service repositories worked on by
 *   the same engineers, `scaleco/infra-config` without pull-request access and
 *   `scaleco/legacy-billing` with metadata only.
 * - `fleetco`: 180 small service repositories and `fleetco/vault` (metadata only).
 */
const ALL = ['metadata:read', 'contents:read', 'pull_requests:read', 'checks:read'] as const;
const METADATA_ONLY = ['metadata:read'] as const;
const NO_PULLS = ['metadata:read', 'contents:read'] as const;
const MONTHS = ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];

function lcg(seed: number) {
  let state = seed;
  return (max: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % max;
  };
}

function seedOf(text: string): number {
  return createHash('sha1').update(text).digest().readUInt32BE(0) % 2147483647;
}

interface RepositoryPlan {
  readonly repository: string;
  readonly people: readonly { readonly identity: string; readonly name: string; readonly departed?: boolean }[];
  readonly areas: readonly string[];
  readonly permissions: readonly string[];
  /** Commits a month for the first person (the area's maintainer); others commit fewer. */
  readonly lead?: number;
}

function generate(plan: RepositoryPlan): GitHubFixtureRepository {
  const next = lcg(seedOf(plan.repository));
  const commits: CommitMetadata[] = [];
  plan.people.forEach((person, index) => {
    // The first person owns the first area alone (a key-person signal per repository); the rest share.
    const home = index === 0 ? (plan.areas[0] as string) : (plan.areas[1 + (index % Math.max(1, plan.areas.length - 1))] ?? (plan.areas[0] as string));
    MONTHS.forEach((month, monthIndex) => {
      const count = index === 0 ? (plan.lead ?? 4) : next(10) < 6 ? 1 + next(2) : 0;
      for (let i = 0; i < count; i += 1) {
        const day = String(1 + ((index * 3 + i * 5) % 27)).padStart(2, '0');
        const at = `${month}-${day}T11:00:00.000Z`;
        commits.push({
          sha: createHash('sha1').update(`${plan.repository}:${person.identity}:${monthIndex}:${i}`).digest('hex'),
          authorIdentity: person.identity,
          authorName: person.name,
          authoredAt: at,
          committedAt: at,
          additions: 3 + next(60),
          deletions: next(20),
          paths: [`${home}/src/file-${i % 4}.ts`],
        });
      }
    });
  });
  commits.sort((a, b) => b.authoredAt.localeCompare(a.authoredAt) || a.sha.localeCompare(b.sha));
  const identityMap: ContributorIdentity[] = plan.people.map((person) =>
    person.departed ? { identity: person.identity, status: 'DEPARTED', departedOn: '2026-03-31' } : { identity: person.identity, status: 'CURRENT', departedOn: null },
  );
  return { repository: plan.repository, defaultBranch: 'main', grantedPermissions: plan.permissions, commits, identityMap, pullRequests: [], reviews: {}, checks: {} };
}

const twinPerson = (n: number) => ({ identity: `tw-dev-${String(n).padStart(2, '0')}`, name: `TwinCo developer ${String(n).padStart(2, '0')} (synthetic)` });
const scalePerson = (index: number) => ({ identity: scalecoIdentity(index), name: scalecoName(index), departed: index % 20 === 19 });
const fleetPerson = (index: number) => ({ identity: `fl-eng-${String(index + 1).padStart(3, '0')}`, name: `FleetCo engineer ${String(index + 1).padStart(3, '0')} (synthetic)`, departed: index % 25 === 24 });

const SCALECO_SERVICES = ['mobile', 'web-console', 'data-platform', 'search', 'payments', 'notifications', 'identity', 'reporting', 'integrations', 'sdk'];
const FLEETCO_SERVICES = Array.from({ length: 180 }, (_, index) => `svc-${String(index + 1).padStart(3, '0')}`);

const PLANS: Readonly<Record<string, () => RepositoryPlan>> = {
  // tw-dev-01 works in both api and web: one person, one key, across repositories.
  'twinco/api': () => ({ repository: 'twinco/api', people: [1, 2, 3, 4, 5].map(twinPerson), areas: ['billing', 'core', 'jobs'], permissions: ALL }),
  'twinco/web': () => ({ repository: 'twinco/web', people: [6, 1, 7, 8, 9].map(twinPerson), areas: ['checkout', 'app', 'ui'], permissions: ALL }),
  'twinco/vault': () => ({ repository: 'twinco/vault', people: [2, 10].map(twinPerson), areas: ['secrets'], permissions: METADATA_ONLY }),
  ...Object.fromEntries(
    SCALECO_SERVICES.map((service, s) => [
      `scaleco/${service}`,
      () => ({ repository: `scaleco/${service}`, people: Array.from({ length: 12 }, (_, i) => scalePerson(5 + s * 37 + i * 3)), areas: ['core', 'api', 'tests'], permissions: ALL }),
    ]),
  ),
  'scaleco/infra-config': () => ({ repository: 'scaleco/infra-config', people: Array.from({ length: 6 }, (_, i) => scalePerson(2_900 + i)), areas: ['terraform', 'helm'], permissions: NO_PULLS }),
  'scaleco/legacy-billing': () => ({ repository: 'scaleco/legacy-billing', people: Array.from({ length: 4 }, (_, i) => scalePerson(2_950 + i)), areas: ['billing'], permissions: METADATA_ONLY }),
  ...Object.fromEntries(
    FLEETCO_SERVICES.map((service, s) => [
      `fleetco/${service}`,
      () => ({ repository: `fleetco/${service}`, people: Array.from({ length: 5 + (s % 4) }, (_, i) => fleetPerson((s * 7 + i * 11) % 300)), areas: ['handlers', 'domain', 'tests'], permissions: ALL, lead: 2 }),
    ]),
  ),
  'fleetco/vault': () => ({ repository: 'fleetco/vault', people: [fleetPerson(0), fleetPerson(1)], areas: ['secrets'], permissions: METADATA_ONLY }),
};

const generated = new Map<string, GitHubFixtureRepository>();

/** A repository of a synthetic organization, generated on first read; undefined for any other name. */
export function organizationFixtureRepository(repository: string): GitHubFixtureRepository | undefined {
  const plan = Object.hasOwn(PLANS, repository) ? PLANS[repository] : undefined;
  if (!plan) return undefined;
  let repo = generated.get(repository);
  if (!repo) {
    repo = generate(plan());
    generated.set(repository, repo);
  }
  return repo;
}

/** The accounts and what each installation selected (as GitHub would list it). */
export const GITHUB_FIXTURE_ORGANIZATIONS: Readonly<Record<string, { readonly selection: 'ALL' | 'SELECTED'; readonly repositories: readonly string[] }>> = {
  twinco: { selection: 'SELECTED', repositories: ['twinco/api', 'twinco/vault', 'twinco/web'] },
  scaleco: { selection: 'ALL', repositories: [SCALECO_REPOSITORY, ...SCALECO_SERVICES.map((service) => `scaleco/${service}`), 'scaleco/infra-config', 'scaleco/legacy-billing'].sort() },
  fleetco: { selection: 'SELECTED', repositories: [...FLEETCO_SERVICES.map((service) => `fleetco/${service}`), 'fleetco/vault'] },
};

/** The fixture installation's selection: the same shape the live App listing returns. */
export function fixtureRepositorySelection(owner: string, max = MAX_SELECTED_REPOSITORIES): RepositorySelection {
  const org = Object.hasOwn(GITHUB_FIXTURE_ORGANIZATIONS, owner) ? GITHUB_FIXTURE_ORGANIZATIONS[owner] : undefined;
  if (!org) throw new GitHubAdapterError('NOT_INSTALLED', 'The Pactlab GitHub App is not installed on this account');
  return {
    owner,
    selection: org.selection,
    repositories: org.repositories.slice(0, max).map((repository) => ({ repository, private: true, archived: repository.endsWith('/legacy-billing') })),
    truncated: org.repositories.length > max,
  };
}
