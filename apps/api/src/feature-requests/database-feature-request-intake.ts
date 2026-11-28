import { UnprocessableEntityException } from '@nestjs/common';
import type { FeatureRequestIntakeItem, FeatureRequestIntakeResult } from '@pactlab/contracts';
import { featureRequests, prismaExecutor, type PrismaClient } from '@pactlab/db';
import { featureRequestReference, screenFeatureRequest } from '@pactlab/domain';
import type { Logger } from '@pactlab/observability';
import type { EmailSender } from '../email-login/email-sender';
import { SlidingWindowLimiter } from '../support-chat/rate-limit';
import type { FeatureRequestIntake } from '../support-chat/feature-request-intake';
import { featureRequestEmails } from './feature-request-emails';

const DAY = 24 * 60 * 60 * 1000;
const MAX_TURNS = 12;
const MAX_TURN_CHARS = 1000;

/**
 * The intake the help chat hands a confirmed feature request to (T-176): it becomes a proposal in the store,
 * never a task. The public site's requests are screened for spam and limited per address; a site visitor's
 * follow-up email is required (the chat's hand-off already insists), so no anonymous request is stored.
 */
export class DatabaseFeatureRequestIntake implements FeatureRequestIntake {
  private readonly perEmail: SlidingWindowLimiter;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: Logger,
    private readonly team: { sender: EmailSender | null; address: string | null },
    now: () => number = Date.now,
  ) {
    this.perEmail = new SlidingWindowLimiter(3, DAY, now);
  }

  async submit(item: FeatureRequestIntakeItem): Promise<FeatureRequestIntakeResult> {
    const title = item.summary.trim().slice(0, 200);
    const description = item.summary.trim();
    if (item.surface === 'SITE') {
      if (item.requester.kind !== 'VISITOR') throw new UnprocessableEntityException({ code: 'EMAIL_REQUIRED' });
      const verdict = screenFeatureRequest({ title, description });
      if (!verdict.ok) throw new UnprocessableEntityException({ code: 'REQUEST_REJECTED', reason: verdict.reason });
      if (!this.perEmail.allow(item.requester.email.toLowerCase())) throw new UnprocessableEntityException({ code: 'RATE_LIMITED' });
    }
    const requester = item.requester;
    const stored = await featureRequests.submit(prismaExecutor(this.prisma), {
      surface: item.surface,
      locale: item.locale,
      page: item.page,
      title,
      description,
      // The requester's own chat words only, capped; the chat never holds pact data.
      excerpt: item.transcript.slice(-MAX_TURNS).map((turn) => ({ role: turn.role, text: turn.text.slice(0, MAX_TURN_CHARS) })),
      userId: requester.kind === 'USER' ? requester.userId : null,
      organizationId: requester.kind === 'USER' ? requester.organizationId : null,
      email: requester.kind === 'VISITOR' ? requester.email : null,
    });
    this.logger.info({ event: 'feature_request.submitted', surface: item.surface, created: stored.created, grouped: stored.similarTo !== null }, 'feature request stored as a proposal');
    if (stored.created && this.team.sender && this.team.address) {
      // Best effort: the proposal is already stored, so a failed notice never loses the request.
      try {
        await this.team.sender.send(featureRequestEmails.teamNotice(this.team.address, featureRequestReference(stored.number), title, item.surface));
      } catch {
        this.logger.warn({ event: 'feature_request.team_notice_failed' }, 'feature request team notice was not sent');
      }
    }
    const status = stored.earlierStatus;
    return { earlierDecision: status === 'DECLINED' || status === 'APPROVED' || status === 'SHIPPED' ? { status, reason: status === 'DECLINED' ? stored.earlierReason : null } : null };
  }
}
