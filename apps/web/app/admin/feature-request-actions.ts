'use server';

import { askFeatureRequestSchema, featureTaskDraftSchema, linkTaskSchema, mergeFeatureRequestSchema, rejectFeatureRequestSchema, reopenFeatureRequestSchema, shipFeatureRequestSchema } from '@pactlab/contracts';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { apiSend } from '../(app)/deals/_lib/api';

const uuid = z.uuid();
const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
};
const split = (value: string) => value.split(/[\s,]+/).filter(Boolean);

/** Back to the request with what happened; a refusal or failure shows as its kind. */
const back = (id: string, outcome: string): never => redirect(`/admin/feature-requests/${id}?outcome=${outcome}`);

async function act(id: string, action: string, body: unknown, ok: string): Promise<never> {
  const result = await apiSend('POST', `/v1/admin/feature-requests/${id}/${action}`, body);
  return back(id, result.kind === 'ok' ? ok : result.kind);
}

export async function startFeatureRequest(id: string): Promise<void> {
  if (!uuid.safeParse(id).success) return;
  await act(id, 'start', {}, 'ok-fr-started');
}

export async function rejectFeatureRequest(id: string, formData: FormData): Promise<void> {
  const parsed = rejectFeatureRequestSchema.safeParse({ reason: text(formData, 'reason') });
  if (!parsed.success || !uuid.safeParse(id).success) return back(id, 'invalid');
  await act(id, 'reject', parsed.data, 'ok-fr-rejected');
}

export async function askFeatureRequest(id: string, formData: FormData): Promise<void> {
  const parsed = askFeatureRequestSchema.safeParse({ question: text(formData, 'question') });
  if (!parsed.success || !uuid.safeParse(id).success) return back(id, 'invalid');
  await act(id, 'ask', parsed.data, 'ok-fr-asked');
}

export async function reopenFeatureRequest(id: string, formData: FormData): Promise<void> {
  const parsed = reopenFeatureRequestSchema.safeParse({ reply: text(formData, 'reply') });
  if (!parsed.success || !uuid.safeParse(id).success) return back(id, 'invalid');
  await act(id, 'reopen', parsed.data, 'ok-fr-reopened');
}

export async function mergeFeatureRequest(id: string, into: string): Promise<void> {
  const parsed = mergeFeatureRequestSchema.safeParse({ into });
  if (!parsed.success || !uuid.safeParse(id).success) return back(id, 'invalid');
  const result = await apiSend('POST', `/v1/admin/feature-requests/${id}/merge`, parsed.data);
  // The duplicate is closed; the request it joined is where the requesters are now.
  redirect(`/admin/feature-requests/${result.kind === 'ok' ? into : id}?outcome=${result.kind === 'ok' ? 'ok-fr-merged' : result.kind}`);
}

/** Approve with the task as edited here: records the decision and shows the issue that files the task. */
export async function approveFeatureRequest(id: string, formData: FormData): Promise<void> {
  const parsed = featureTaskDraftSchema.safeParse({
    engine: 'claude',
    model: text(formData, 'model'),
    lane: text(formData, 'lane').trim(),
    context: text(formData, 'context'),
    touches: split(text(formData, 'touches')),
    needs: split(text(formData, 'needs')).filter((entry) => entry.toLowerCase() !== 'none'),
  });
  if (!parsed.success || !uuid.safeParse(id).success) return back(id, 'invalid');
  const result = await apiSend('POST', `/v1/admin/feature-requests/${id}/approve`, parsed.data);
  back(id, result.kind === 'ok' ? 'ok-fr-approved' : result.kind);
}

export async function linkFeatureRequestTask(id: string, formData: FormData): Promise<void> {
  const taskId = text(formData, 'taskId').trim().toUpperCase();
  const parsed = linkTaskSchema.safeParse({ taskId, taskFile: `tasks/ready/${taskId}.md` });
  if (!parsed.success || !uuid.safeParse(id).success) return back(id, 'invalid');
  await act(id, 'task', parsed.data, 'ok-fr-task');
}

export async function shipFeatureRequest(id: string, formData: FormData): Promise<void> {
  const parsed = shipFeatureRequestSchema.safeParse({ prUrl: text(formData, 'prUrl'), whatsNewUrl: text(formData, 'whatsNewUrl'), shipped: formData.get('shipped') === 'on' });
  if (!parsed.success || !uuid.safeParse(id).success) return back(id, 'invalid');
  await act(id, 'ship', parsed.data, 'ok-fr-shipped');
}
