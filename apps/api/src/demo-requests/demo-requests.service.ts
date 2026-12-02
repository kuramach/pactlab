import { ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common';
import type { DemoRequestBody, DemoRequestRole, DemoRequestView, Page } from '@pactlab/contracts';
import { demoRequestOps, demoRequests, OperatorRequiredError, prismaExecutor, type PrismaClient, type SqlExecutor } from '@pactlab/db';
import { newId, type TenantContext } from '@pactlab/domain';
import type { EmailSender } from '../email-login/email-sender';
import { keyedHash, normalizeEmail } from '../email-login/client-address';
import { PRISMA } from '../tokens';

export const DEMO_REQUEST_SETTINGS = Symbol('DEMO_REQUEST_SETTINGS');
export interface DemoRequestSettings {
  readonly emailSender: EmailSender | null;
  /** Where Pactlab is told: SUPPORT_TEAM_EMAIL, else OPERATOR_EMAIL. Null: the console is the only place it shows. */
  readonly teamEmail: string | null;
  /** Keys the address and client-address hashes (the rate limits). */
  readonly hashSecret: string;
  /** The web app: the operator console's link in the team email. */
  readonly appOrigin: string;
}

const ROLE_WORDS: Record<DemoRequestRole, string> = { BUYING: 'Buying', SELLING: 'Selling', ADVISING: 'Advising' };

/**
 * Book a demo (T-214g): the website's form posts here through the app. The visitor's answer is always the
 * same ("received"), whether the request was stored, rate limited or caught by the honeypot. Pactlab is told
 * by email (the team address) and the request is listed in the operator console. The visitor is sent nothing:
 * the address is unconfirmed, so emailing it would let the form send mail to anyone. Addresses, names and
 * notes are never logged.
 */
@Injectable()
export class DemoRequestsService {
  private readonly logger = new Logger(DemoRequestsService.name);
  private readonly sql: SqlExecutor;

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(DEMO_REQUEST_SETTINGS) private readonly settings: DemoRequestSettings,
  ) {
    this.sql = prismaExecutor(prisma);
  }

  async request(body: DemoRequestBody, address: string): Promise<{ status: 'RECEIVED' }> {
    // The honeypot: a filled one gets the same answer and nothing happens.
    if (body.website) return { status: 'RECEIVED' };
    const email = normalizeEmail(body.email);
    const id = newId();
    const stored = await demoRequests.file(this.prisma, {
      id,
      email,
      emailHash: keyedHash(this.settings.hashSecret, `demo-email:${email}`),
      name: body.name,
      company: body.company,
      role: body.role,
      industry: body.industry,
      note: body.note,
      locale: body.locale,
      ipHash: keyedHash(this.settings.hashSecret, `demo-ip:${address}`),
    });
    if (!stored) {
      this.logger.log({ outcome: 'rate_limited' }, 'demo_request.received');
      return { status: 'RECEIVED' };
    }
    this.logger.log({ outcome: 'stored', role: body.role, locale: body.locale }, 'demo_request.received');
    await this.tell({ ...body, id, email });
    return { status: 'RECEIVED' };
  }

  /** Email the team. A failure leaves `notified_at` empty, so the console shows the request as not emailed. */
  private async tell(request: DemoRequestBody & { id: string; email: string }): Promise<void> {
    const { emailSender, teamEmail } = this.settings;
    if (!emailSender || !teamEmail) return;
    const console = new URL('/admin?tab=leads', this.settings.appOrigin).toString();
    const text = [
      'Someone asked for a demo on the website.',
      '',
      `Name: ${request.name}`,
      `Work email: ${request.email}`,
      `Company: ${request.company}`,
      `They are: ${ROLE_WORDS[request.role]}`,
      `Industry: ${request.industry ?? 'not said'}`,
      `Page language: ${request.locale}`,
      ...(request.note ? ['', 'Note:', request.note] : []),
      '',
      `Reply to them from your own mailbox. Every request is also in the operator console: ${console}`,
    ].join('\n');
    // handled (T-125): the request is stored either way; the console shows it as "not emailed", so the team still sees it.
    const sent = await emailSender.send({ to: teamEmail, subject: `Demo request: ${request.company.slice(0, 80)}`, text }).then(
      () => true,
      (error: unknown) => {
        this.logger.warn({ errorClass: error instanceof Error ? error.name : 'unknown' }, 'demo_request.email_failed');
        return false;
      },
    );
    if (sent) await demoRequests.notified(this.prisma, request.id);
  }

  /** Operators: the requests, newest first. */
  async page(tenant: TenantContext, query: { cursor?: string; limit: number }): Promise<Page<DemoRequestView>> {
    try {
      const page = await demoRequestOps.page(this.sql, tenant.userId, { limit: query.limit, ...(query.cursor ? { cursor: query.cursor } : {}) });
      return {
        ...page,
        items: page.items.map((row) => ({
          id: row.id,
          email: row.email,
          name: row.name,
          company: row.company,
          role: row.role as DemoRequestRole,
          industry: row.industry,
          note: row.note,
          locale: row.locale as DemoRequestView['locale'],
          notifiedAt: row.notifiedAt?.toISOString() ?? null,
          createdAt: row.createdAt.toISOString(),
        })),
      };
    } catch (error) {
      if (error instanceof OperatorRequiredError) throw new ForbiddenException();
      throw error;
    }
  }
}
