import { z } from 'zod';
import { pageQuerySchema } from './pagination';

/**
 * Feature requests from the help chat (T-176): the operator's triage queue and a requester's own list.
 * Product feedback only, never pact data. Money, ownership and KPIs never appear here.
 */
export const FEATURE_REQUEST_STATUSES = ['SUBMITTED', 'IN_TRIAGE', 'NEEDS_INFO', 'APPROVAL_PENDING', 'APPROVED', 'DECLINED', 'MERGED', 'SHIPPED'] as const;
export type FeatureRequestStatusValue = (typeof FEATURE_REQUEST_STATUSES)[number];

const path = z.string().regex(/^[A-Za-z0-9._/-]{1,120}$/).refine((value) => !value.includes('..') && !value.startsWith('/'), 'a path inside the repository');
const taskRef = z.string().regex(/^T-\d{3,5}[a-z]?$/);
const optionalText = (max: number) => z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), z.string().trim().max(max).nullable().default(null));
const optionalUrl = z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? null : value), z.url({ protocol: /^https$/ }).max(500).nullable().default(null));

export const featureRequestParamsSchema = z.strictObject({ requestId: z.uuid() });
export const featureRequestsQuerySchema = pageQuerySchema.extend({ status: z.enum(FEATURE_REQUEST_STATUSES).optional(), q: z.string().trim().min(1).max(120).optional() }).strict();

/** The task Kumar approves, as edited from the proposed tier and touches. */
export const featureTaskDraftSchema = z.strictObject({
  engine: z.literal('claude'),
  model: z.enum(['sonnet', 'opus']),
  lane: z.string().regex(/^[a-z][a-z-]{0,20}$/),
  context: z.enum(['light', 'standard', 'deep']),
  touches: z.array(path).min(1).max(20),
  needs: z.array(taskRef).max(10).default([]),
});
export type FeatureTaskDraftInput = z.infer<typeof featureTaskDraftSchema>;

export const rejectFeatureRequestSchema = z.strictObject({ reason: optionalText(500) });
export const askFeatureRequestSchema = z.strictObject({ question: z.string().trim().min(3).max(1000) });
export const reopenFeatureRequestSchema = z.strictObject({ reply: optionalText(2000) });
export const mergeFeatureRequestSchema = z.strictObject({ into: z.uuid() });
export const linkTaskSchema = z.strictObject({ taskId: taskRef, taskFile: z.string().regex(/^tasks\/[a-z]+\/T-\d{3,5}[a-z]?\.md$/) });
export const shipFeatureRequestSchema = z.strictObject({ prUrl: optionalUrl, whatsNewUrl: optionalUrl, shipped: z.boolean().default(false) });
export const replyFeatureRequestSchema = z.strictObject({ message: z.string().trim().min(1).max(2000) });

/** The signed callback the triage-to-task workflow makes once the task file is written. */
export const taskFiledCallbackSchema = z.strictObject({ proposalId: z.uuid(), taskId: taskRef, taskFile: z.string().regex(/^tasks\/[a-z]+\/T-\d{3,5}[a-z]?\.md$/) });

export interface FeatureRequestSummaryView {
  id: string;
  reference: string;
  title: string;
  surface: 'SITE' | 'APP';
  locale: string;
  page: string;
  status: FeatureRequestStatusValue;
  supporters: number;
  /** A suggested duplicate for the triager to confirm; nothing is merged without it. */
  similar: { id: string; reference: string; status: string; reason: string | null } | null;
  decisionReason: string | null;
  taskId: string | null;
  createdAt: string;
}

export interface FeatureRequestDetailView extends FeatureRequestSummaryView {
  description: string;
  excerpt: unknown[];
  infoQuestion: string | null;
  infoReply: string | null;
  taskFile: string | null;
  prUrl: string | null;
  whatsNewUrl: string | null;
  /** The first guess at the task, from where it was asked; edited before it is written. */
  proposedTask: FeatureTaskDraftInput;
  /** The approved task, once the operator has approved. */
  approvedTask: FeatureTaskDraftInput | null;
  /** While the approval waits for its task file: the issue that files it. */
  approvalIssue: { issueUrl: string | null; issueTitle: string; issueBody: string } | null;
  requesters: { userId: string | null; organizationName: string | null; email: string | null; locale: string; askedAt: string }[];
  updatedAt: string;
}

/** What the approve action returns: the link that opens the issue the workflow turns into the task file. */
export interface ApproveFeatureRequestView {
  status: FeatureRequestStatusValue;
  /** GitHub's new-issue page with the task and the requester's words filled in; null when no repository is set. */
  issueUrl: string | null;
  issueTitle: string;
  issueBody: string;
}

export interface MyFeatureRequestView {
  id: string;
  reference: string;
  title: string;
  description: string;
  status: 'SUBMITTED' | 'IN_TRIAGE' | 'NEEDS_INFO' | 'APPROVED' | 'DECLINED' | 'SHIPPED';
  statusLabel: string;
  statusDetail: string;
  /** Only for a declined request. */
  reason: string | null;
  /** Only while the team's question is open. */
  question: string | null;
  taskId: string | null;
  prUrl: string | null;
  /** Only once shipped. */
  whatsNewUrl: string | null;
  askedAt: string;
  updatedAt: string;
}
