import { createHash, createHmac, randomBytes } from 'node:crypto';
import { ForbiddenException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { LeadConfirmedView, LeadRequestBody, LeadSummaryView } from '@pactlab/contracts';
import { leadOps, leads, OperatorRequiredError, prismaExecutor, type PrismaClient, type SqlExecutor } from '@pactlab/db';
import { isLeadMagnet, LEAD_MAGNETS, LEAD_SEGMENTS, magnetDocument, newId, type LeadMagnet, type TenantContext } from '@pactlab/domain';
import type { EmailSender } from '../email-login/email-sender';
import { emails } from '../email-login/emails';
import { keyedHash, normalizeEmail } from '../email-login/client-address';
import type { SuppressionList } from '../email-login/ses-email-sender';
import { PRISMA } from '../tokens';

export const LEAD_SETTINGS = Symbol('LEAD_SETTINGS');
export interface LeadSettings {
  readonly emailSender: EmailSender | null;
  /** The do-not-send list (T-109); null skips the check (tests without a token secret). */
  readonly suppression: SuppressionList | null;
  /** Keys the address and client-address hashes and the unsubscribe tokens. */
  readonly hashSecret: string;
  /** The web app: the confirmation and unsubscribe pages. */
  readonly appOrigin: string;
  /** Where /v1 is reachable from outside: the one-click unsubscribe in the List-Unsubscribe header. */
  readonly apiOrigin: string;
  /** The website: the guides' downloads and "Run a pact" (/try). */
  readonly siteOrigin: string;
  /** MARKETING_ENABLED: guide requests are taken. Off by default (Kumar, 2026-11-29). */
  readonly capture: boolean;
  /** MARKETING_POSTAL_ADDRESS (CAN-SPAM): without it no nurture email is ever sent. */
  readonly postalAddress: string | null;
  /** Run the sweep on a timer in this process (deployed and local); tests run it directly. */
  readonly scheduled: boolean;
  readonly intervalMs: number;
}

const CONFIRM_DAYS = 7;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** The unsubscribe link's token, derived from the lead (so it is never stored, only its hash). */
export const unsubscribeToken = (secret: string, leadId: string) => createHmac('sha256', secret).update(`lead-unsubscribe:${leadId}`, 'utf8').digest('base64url');

/** Whether nurture email can be sent at all: capture on, a postal address, and a sender. */
export const nurtureOn = (settings: LeadSettings) => settings.capture && Boolean(settings.postalAddress?.trim()) && settings.emailSender !== null;

/**
 * Marketing leads (T-088, ADR 0077). A visitor asks for a guide; the answer is always the same, so it never
 * says whether an address is known. The confirmation email (the only email before consent) carries the
 * download link; nurture starts only from that confirmation. Addresses, names and links are never logged.
 */
@Injectable()
export class LeadsService {
  private readonly logger = new Logger(LeadsService.name);
  private readonly sql: SqlExecutor;

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(LEAD_SETTINGS) private readonly settings: LeadSettings,
  ) {
    this.sql = prismaExecutor(prisma);
  }

  downloadUrl(magnet: LeadMagnet): string {
    return new URL(`/downloads/${magnetDocument(magnet).file}`, this.settings.siteOrigin).toString();
  }

  async request(body: LeadRequestBody, address: string): Promise<{ status: 'CHECK_EMAIL' }> {
    if (!this.settings.capture) throw new ServiceUnavailableException({ code: 'MARKETING_OFF' });
    // The honeypot: a filled one gets the same answer and nothing happens.
    if (body.website) return { status: 'CHECK_EMAIL' };
    const email = normalizeEmail(body.email);
    const id = newId();
    const token = randomBytes(32).toString('base64url');
    const recorded = await leads.file(this.prisma, {
      id,
      email,
      emailHash: keyedHash(this.settings.hashSecret, `lead-email:${email}`),
      name: body.name,
      segment: body.segment,
      magnet: body.magnet,
      sourcePath: body.sourcePath,
      ipHash: keyedHash(this.settings.hashSecret, `lead-ip:${address}`),
      confirmTokenHash: sha256(token),
      // For a repeat request the stored lead keeps its own id and unsubscribe hash.
      unsubscribeTokenHash: sha256(unsubscribeToken(this.settings.hashSecret, id)),
    });
    if (recorded && this.settings.emailSender) {
      const link = new URL(`/guides/confirm/${token}`, this.settings.appOrigin).toString();
      const message = emails.leadConfirm(email, { title: magnetDocument(body.magnet).title, link, days: CONFIRM_DAYS, series: nurtureOn(this.settings) });
      // handled (T-125): the visitor is told the email could not be sent and to try again. A new and a known
      // address both send, so this answer says nothing about whether the address was known.
      const sent = await this.settings.emailSender.send(message).then(
        () => true,
        (error: unknown) => {
          this.logger.warn({ errorClass: error instanceof Error ? error.name : 'unknown' }, 'lead confirmation email failed');
          return false;
        },
      );
      if (!sent) throw new ServiceUnavailableException({ code: 'EMAIL_UNAVAILABLE' });
    }
    return { status: 'CHECK_EMAIL' };
  }

  async confirm(token: string): Promise<LeadConfirmedView> {
    const confirmed = await leads.confirm(this.prisma, sha256(token), nurtureOn(this.settings));
    if (!confirmed || !isLeadMagnet(confirmed.magnet)) throw new NotFoundException();
    return { magnet: confirmed.magnet, title: magnetDocument(confirmed.magnet).title, downloadUrl: this.downloadUrl(confirmed.magnet) };
  }

  /** Unsubscribe always works, even with marketing switched off. */
  async unsubscribe(token: string): Promise<{ status: 'UNSUBSCRIBED' }> {
    if (!(await leads.unsubscribe(this.prisma, sha256(token)))) throw new NotFoundException();
    return { status: 'UNSUBSCRIBED' };
  }

  private async asOperator<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof OperatorRequiredError) throw new ForbiddenException();
      throw error;
    }
  }

  /** Counts only, never addresses: operators. */
  summary(tenant: TenantContext): Promise<LeadSummaryView> {
    return this.asOperator(async () => {
      const rows = await leadOps.counts(this.sql, tenant.userId);
      const sum = (filter: (row: (typeof rows)[number]) => boolean) => rows.filter(filter).reduce((total, row) => total + row.leads, 0);
      const steps = [...new Set(rows.filter((row) => row.confirmed && !row.unsubscribed).map((row) => row.step))].sort((a, b) => a - b);
      return {
        capture: this.settings.capture,
        nurture: nurtureOn(this.settings),
        total: sum(() => true),
        confirmed: sum((row) => row.confirmed),
        unsubscribed: sum((row) => row.unsubscribed),
        bySegment: LEAD_SEGMENTS.map((segment) => ({ segment, leads: sum((row) => row.segment === segment), confirmed: sum((row) => row.segment === segment && row.confirmed) })),
        byMagnet: LEAD_MAGNETS.map((magnet) => ({ magnet, leads: sum((row) => row.magnet === magnet) })),
        byStep: steps.map((step) => ({ step, leads: sum((row) => row.confirmed && !row.unsubscribed && row.step === step) })),
      };
    });
  }

  /** Every confirmed lead with an address, as CSV for the pipeline table; operators, audited. */
  exportCsv(tenant: TenantContext): Promise<string> {
    return this.asOperator(async () => {
      const lines = ['email,name,segment,guide,emails_sent,requested_at,confirmed_at,last_email_at'];
      let cursor: string | undefined;
      do {
        const page = await leadOps.exportPage(this.sql, tenant.userId, { limit: 100, ...(cursor ? { cursor } : {}) });
        for (const row of page.items) {
          lines.push([row.email, row.name ?? '', row.segment, row.magnet, String(row.step), row.createdAt.toISOString(), row.confirmedAt.toISOString(), row.lastSentAt?.toISOString() ?? ''].map(csvCell).join(','));
        }
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      await leadOps.recordExport(this.sql, tenant.userId, tenant.organizationId);
      return `${lines.join('\n')}\n`;
    });
  }
}

/** A CSV cell: quoted, and never read as a formula by a spreadsheet. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}
