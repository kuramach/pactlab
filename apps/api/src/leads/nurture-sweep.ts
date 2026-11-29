import { Inject, Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { leads, type PrismaClient } from '@pactlab/db';
import { isLeadMagnet, isLeadSegment, magnetDocument } from '@pactlab/domain';
import type { Logger } from '@pactlab/observability';
import { EmailSuppressedError } from '../email-login/ses-email-sender';
import { LOGGER, PRISMA } from '../tokens';
import { LEAD_SETTINGS, LeadsService, nurtureOn, unsubscribeToken, type LeadSettings } from './leads.service';
import { NURTURE_DAYS, nurtureEmail } from './nurture';

const DAY_MS = 86_400_000;
const BATCH = 25;
/** A claimed lead is someone else's for this long; a crashed pass's leads come back after it. */
const LEASE_SECONDS = 600;

export interface SweepOutcome {
  purged: number;
  sent: number;
  stopped: number;
  failed: number;
}

/**
 * The nurture sweep (T-088): every 10 minutes in the API process. Each pass runs retention housekeeping
 * and, only when nurture is on (marketing enabled, a postal address and a sender), sends the emails that
 * are due: claimed with a lease so several API tasks never send the same one, the do-not-send list
 * checked first, and the lead advanced only after its email went out. Replay-safe.
 */
@Injectable()
export class NurtureSweep implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<SweepOutcome> | null = null;

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(LEAD_SETTINGS) private readonly settings: LeadSettings,
    @Inject(LeadsService) private readonly service: LeadsService,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.settings.scheduled) return;
    const tick = () => {
      this.timer = setTimeout(() => {
        // handled: a lead whose email failed stays due and is retried when its lease lapses; this only logs a pass that could not start.
        void this.run().catch((error: unknown) => this.logger.warn({ errorClass: error instanceof Error ? error.name : 'unknown' }, 'nurture sweep failed'));
        tick();
      }, this.settings.intervalMs);
      this.timer.unref();
    };
    tick();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearTimeout(this.timer);
  }

  /** One pass. Concurrent calls share the pass already running. */
  run(): Promise<SweepOutcome> {
    this.running ??= this.pass().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private suppressed(email: string): Promise<string | null> {
    // silent-ok: an unreadable list sends anyway, as the SES sender does; it checks the list again and SES suppression stays the floor.
    return this.settings.suppression?.check(email).catch(() => null) ?? Promise.resolve(null);
  }

  private async pass(): Promise<SweepOutcome> {
    const outcome: SweepOutcome = { purged: await leads.purge(this.prisma), sent: 0, stopped: 0, failed: 0 };
    const sender = this.settings.emailSender;
    const postalAddress = this.settings.postalAddress?.trim();
    if (!nurtureOn(this.settings) || !sender || !postalAddress) return outcome;
    for (const lead of await leads.claimDue(this.prisma, BATCH, LEASE_SECONDS)) {
      const segment = isLeadSegment(lead.segment) ? lead.segment : null;
      const magnet = isLeadMagnet(lead.magnet) ? lead.magnet : null;
      if (!segment || !magnet || (await this.suppressed(lead.email))) {
        await leads.stop(this.prisma, lead.id);
        outcome.stopped += 1;
        continue;
      }
      const token = unsubscribeToken(this.settings.hashSecret, lead.id);
      const message = nurtureEmail(lead.email, segment, lead.step, {
        guideTitle: magnetDocument(magnet).title,
        postalAddress,
        links: {
          runAPact: new URL('/try/', this.settings.siteOrigin).toString(),
          guide: this.service.downloadUrl(magnet),
          unsubscribe: new URL(`/guides/unsubscribe/${token}`, this.settings.appOrigin).toString(),
          oneClick: new URL(`/v1/leads/unsubscribe/${token}`, this.settings.apiOrigin).toString(),
        },
      });
      if (!message) {
        await leads.stop(this.prisma, lead.id);
        outcome.stopped += 1;
        continue;
      }
      try {
        await sender.send(message);
      } catch (error) {
        if (error instanceof EmailSuppressedError) {
          await leads.stop(this.prisma, lead.id);
          outcome.stopped += 1;
        } else {
          // The lease lapses and the email is tried again on a later pass. Never the address.
          this.logger.warn({ errorClass: error instanceof Error ? error.name : 'unknown', step: lead.step }, 'nurture email failed');
          outcome.failed += 1;
        }
        continue;
      }
      const following = NURTURE_DAYS[lead.step + 1];
      const current = NURTURE_DAYS[lead.step] ?? 0;
      // The spacing between emails holds even when the sweep was off for a while: never two at once.
      const next = following === undefined ? null : new Date(Date.now() + (following - current) * DAY_MS);
      await leads.advance(this.prisma, lead.id, lead.step + 1, next);
      outcome.sent += 1;
    }
    return outcome;
  }
}
