# ADR 0076: Many repositories per deal: a GitHub account connection over the seller's selection, one sync run per repository (T-056)

**Status:** accepted for the first slice (Kumar split it out of T-055, 2026-10-22). Amends ADR 0005 (one connection was one repository). Three choices below are flagged for Kumar's review.

## Context
- A target with thousands of engineers has hundreds of repositories. Until now one GitHub connection was one repository (`repository` in its config), so a deal lead added them one at a time.
- T-055 made Engineering correct at 3,000 people and 144,000 activity rows; it already sums activity across every GitHub connection of a pact, and contributor keys are deal-scoped (`contributorKey(dealId, identity)`), so one person joins across repositories.

## Decision
1. **An account connection, and one child per repository.** A new provider, `github_org`, holds the GitHub account (organization or user) and how it is read. Each approved repository is an ordinary `github` connection with `parent_connection_id` naming the account (composite key, same organization and deal; expand-only migration `20270207000000_github_repository_sets`; at most one child per repository, case-insensitively). Everything per repository is reused unchanged: idempotent sync runs, content-hash ingestion, lineage, withdrawal filters, code-signal findings, RLS and visibility.
2. **The seller approves the selection.**
   - **App:** the installation's own selection. Read with the app JWT (`GET /orgs/{org}/installation`, else `GET /users/{username}/installation`), an installation token asking for `metadata:read` only, then `GET /installation/repositories`, 100 a page. Verified against GitHub's REST docs, 2026-11-29. Syncs keep ADR 0005's per-repository tokens (`contents`, `metadata`, `pull_requests`, `checks`, narrowed to one repository).
   - **Token or public:** the repositories listed when connecting (at most 500, GitHub's own limit for a narrowed token; all of the account). A fine-grained token's repositories are not discovered: no endpoint for that was verified, so the seller lists them.
   - **Fixture:** synthetic installations behind the same function.
   - At most 1,000 repositories per connection; a larger installation is marked truncated.
3. **Shown and audited.** The deal lead sees the selection (`GET …/connections/:id/repositories`, keyset-paged, by state). **Read the selection again** compares it with the children: new ones are added (`connection.repository_added`), ones no longer selected are removed (`connection.repository_removed`, the child becomes `DISABLED`), ones selected again come back (`connection.repository_restored`). A listing's repository of another account is never added.
4. **Removed means no longer counted, never erased.** A removed repository's evidence and the findings drafted from it stay (lineage, spec invariant 5); Engineering leaves its activity out and says how many were removed. *Flag for Kumar:* the alternative is to keep counting what was already read.
5. **Sync at scale.** `POST …/connections/:id/repository-syncs` (202, an Idempotency-Key) requests one run per active repository, keyed `<key>:<repository connection>`, so a replayed key requests nothing. `scope: UNFINISHED` resumes: only repositories whose latest run failed, hit the rate limit or never ran. Each run:
   - is executed by `runRepositorySync` (`@pactlab/db`): the same replay-safe engine, then that repository's ghost-commit and key-person drafts;
   - records a provider failure on the run with its adapter code (`GitHubAdapterError:PERMISSION_DENIED`) and keeps up to 25 source issues (`sync_runs.issues`), so Sources shows truncation and unreadable pull requests per repository;
   - never stops the others;
   - on GitHub's rate limit, records `RATE_LIMITED` with how long GitHub asked to wait (`retry-after`, else `x-ratelimit-reset`, else a minute).
   Successful repository runs do not notify one by one (hundreds of digests); failures still do.
6. **Where runs execute.** A queue seam (`REPOSITORY_SYNC_QUEUE`):
   - **Worker:** one BullMQ `evidence.sync_run` job per repository; bounded by `WORKER_CONCURRENCY`; a rate-limited job re-queues itself after the wait (at most 6 times, 30 s to 1 h), never retried at once.
   - **API process (default):** a few at a time (4), in the background; a rate limit waits for a person's resume.
   *Deviation, flagged for Kumar:* the API uses the in-process runner by default. Deployed workers carry neither the GitHub App key nor the credential store (CDK and `@pactlab/config` are outside this task's paths), so a live App sync on the worker would fail closed. The worker reads the same variables (`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY_PATH`, local secrets) and works locally; switching the API to it is a wiring change in `main.ts` once the worker's task carries them.
7. **Evidence and Engineering.** Head, activity, pull requests and links already carry `repository`; a finding cites its repository's head evidence and exact commit. In a pact with more than one repository, areas read `repository/area` (the short name unless two accounts share it), applied when Engineering reads the rows, so stored evidence is unchanged. `?repository=` filters the overview and people to one repository's code activity (delivery is not split by repository, and the page says so). Completeness notes count an account's repositories by state instead of one line each. T-055's calculation is unchanged.
8. **Fixtures** (`github/fixture-organizations.ts`): `twinco` (three repositories, one person in two, `twinco/vault` metadata-only so its sync fails), `scaleco` (T-055's monorepo plus ten service repositories by the same engineers, `scaleco/infra-config` without pull requests, `scaleco/legacy-billing` metadata-only) and `fleetco` (180 small repositories plus `fleetco/vault`).

## Consequences
- Rollback: the migration's header. Older code reads child connections as ordinary repository connections and ignores `issues`.
- Still per repository: findings' titles name the subsystem, not the repository (the citation carries it; titles are in `packages/domain`, outside this task). *Flag for Kumar.*
- Not in this slice: Bitbucket and GitLab, live scanning across repositories, discovering a fine-grained token's repositories, the worker path in deployed environments.
