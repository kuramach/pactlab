import { ANONYMOUS_CREDENTIAL_REF, type ConnectionMode } from '../contract';
import type { SecretStore } from '../credentials';
import { AnonymousAuth, GITHUB_APP_CREDENTIAL_REF, TokenAuth, type AppAuth } from './auth';
import { fixtureRepositorySelection } from './fixture-organizations';
import type { GitHubAuthResolver } from './live.adapter';
import { GitHubAdapterError, MAX_SELECTED_REPOSITORIES, type GitHubOrganizationConfig, type RepositorySelection } from './types';

/**
 * Which credential a GitHub connection reads with, from its credential
 * reference: Pactlab's App, none (public), or the seller's stored token. One
 * resolver for the API and the worker, so a repository syncs the same either way.
 */
export function githubAuthResolver(deps: { readonly app: AppAuth | null; readonly secrets: SecretStore }): GitHubAuthResolver {
  return (scope) =>
    scope.credentialRef === GITHUB_APP_CREDENTIAL_REF
      ? deps.app
      : scope.credentialRef === ANONYMOUS_CREDENTIAL_REF
        ? new AnonymousAuth()
        : scope.credentialRef
          ? new TokenAuth(deps.secrets)
          : null;
}

/**
 * The repositories a GitHub account connection covers (T-056). With the App,
 * whatever the seller selected on the installation; with a token or as public,
 * the repositories listed when connecting; in fixture mode, the synthetic
 * installation's selection.
 */
export async function readRepositorySelection(
  connection: { readonly mode: ConnectionMode; readonly credentialRef: string | null; readonly config: GitHubOrganizationConfig },
  deps: { readonly app: AppAuth | null },
): Promise<RepositorySelection> {
  const { owner } = connection.config;
  if (connection.mode === 'FIXTURE') return fixtureRepositorySelection(owner);
  if (connection.credentialRef === GITHUB_APP_CREDENTIAL_REF) {
    if (!deps.app) throw new GitHubAdapterError('NO_CREDENTIAL', 'The Pactlab GitHub App is not set up on this server');
    return deps.app.installationRepositories(owner, MAX_SELECTED_REPOSITORIES);
  }
  const listed = connection.config.repositories ?? [];
  return { owner, selection: 'LISTED', repositories: listed.map((repository) => ({ repository, private: false, archived: false })), truncated: false };
}

export interface SelectionChange {
  /** Repositories new to the connection. */
  readonly added: readonly string[];
  /** Repositories removed earlier and selected again. */
  readonly restored: readonly string[];
  /** Repositories no longer in the selection. */
  readonly removed: readonly string[];
}

/**
 * What changes when a selection is read again: compared case-insensitively
 * (GitHub names are), each repository named as the selection spells it.
 */
export function selectionChange(
  current: readonly { readonly repository: string; readonly active: boolean }[],
  selection: RepositorySelection,
): SelectionChange {
  const known = new Map(current.map((entry) => [entry.repository.toLowerCase(), entry]));
  const wanted = new Map(selection.repositories.map((entry) => [entry.repository.toLowerCase(), entry.repository]));
  const added: string[] = [];
  const restored: string[] = [];
  for (const [key, repository] of wanted) {
    const entry = known.get(key);
    if (!entry) added.push(repository);
    else if (!entry.active) restored.push(entry.repository);
  }
  const removed = current.filter((entry) => entry.active && !wanted.has(entry.repository.toLowerCase())).map((entry) => entry.repository);
  return { added: added.sort(), restored: restored.sort(), removed: removed.sort() };
}
