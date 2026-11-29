'use server';

import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { dealsApi, type SendResult } from '../../../_lib/api';

// Mirrors the API: an account is letters, digits and hyphens; a repository is owner/name.
const owner = z.string().trim().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/);
const repository = z
  .string()
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_.-]{1,100}$/)
  .refine((value) => !['.', '..'].includes(value.split('/')[1] ?? ''));
const repositories = z.array(repository).min(1).max(500);

const input = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('APP'), owner }),
  z.strictObject({ method: z.literal('PUBLIC'), owner, repositories }),
  z.strictObject({ method: z.literal('TOKEN'), owner, repositories, token: z.string().trim().regex(/^[A-Za-z0-9_]{20,255}$/) }),
]);

/** The outcome a failed call shows: stable keys the page words in the reader's language. */
function failure(result: SendResult<unknown>): string {
  if (result.kind === 'invalid') return result.code ? 'unprocessable' : 'invalid';
  if (result.kind === 'conflict' || result.kind === 'forbidden') return result.kind;
  return 'failed';
}

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
};

/** Connect a live GitHub account (T-056); then its repositories page. The token is passed on once and never kept here. */
export async function connectAccount(dealId: string, formData: FormData): Promise<void> {
  if (!z.uuid().safeParse(dealId).success) redirect('/deals');
  const method = text(formData, 'method');
  const listed = text(formData, 'repositories').split(/\s+/).map((line) => line.trim()).filter(Boolean);
  const parsed = input.safeParse(
    method === 'APP' ? { method, owner: text(formData, 'owner') } : method === 'TOKEN' ? { method, owner: text(formData, 'owner'), repositories: listed, token: text(formData, 'token') } : { method: 'PUBLIC', owner: text(formData, 'owner'), repositories: listed },
  );
  if (!parsed.success) redirect(`/deals/${dealId}/sources/github?account=invalid#account`);
  const result = await dealsApi.connectGitHubAccount(dealId, parsed.data);
  if (result.kind !== 'ok') redirect(`/deals/${dealId}/sources/github?account=${failure(result)}#account`);
  redirect(`/deals/${dealId}/sources/github/${result.data.connectionId}?outcome=ok-connected`);
}

/** A synthetic account (local and test environments): TwinCo, ScaleCo or FleetCo. */
export async function connectSyntheticAccount(dealId: string, formData: FormData): Promise<void> {
  if (!z.uuid().safeParse(dealId).success) redirect('/deals');
  const parsed = owner.safeParse(text(formData, 'owner'));
  if (!parsed.success) redirect(`/deals/${dealId}/sources/synthetic?outcome=choose`);
  const result = await dealsApi.connectFixtureAccount(dealId, parsed.data);
  if (result.kind !== 'ok') redirect(`/deals/${dealId}/sources/synthetic?outcome=${result.kind === 'forbidden' ? 'forbidden' : 'invalid'}`);
  redirect(`/deals/${dealId}/sources/github/${result.data.connectionId}?outcome=ok-connected`);
}

/** Sync every repository, or only the unfinished ones (a resume). */
export async function syncRepositories(dealId: string, connectionId: string, scope: 'ALL' | 'UNFINISHED'): Promise<void> {
  if (!z.uuid().safeParse(dealId).success || !z.uuid().safeParse(connectionId).success) redirect('/deals');
  const result = await dealsApi.syncRepositories(dealId, connectionId, scope, `web-${randomUUID()}`);
  redirect(`/deals/${dealId}/sources/github/${connectionId}?outcome=${result.kind === 'ok' ? 'ok-synced' : failure(result)}`);
}

/** Read the seller's selection again; additions and removals are audited by the API. */
export async function refreshRepositories(dealId: string, connectionId: string): Promise<void> {
  if (!z.uuid().safeParse(dealId).success || !z.uuid().safeParse(connectionId).success) redirect('/deals');
  const result = await dealsApi.refreshRepositories(dealId, connectionId);
  redirect(`/deals/${dealId}/sources/github/${connectionId}?outcome=${result.kind === 'ok' ? 'ok-refreshed' : failure(result)}`);
}
