import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import type { CertificationStateValue, CertificationView, ExamAttemptSummaryView, ExamAttemptView, Page } from '@pactlab/contracts';
import { OperatorRequiredError, resellerCertification, resellers, type AttemptSummaryRow, type PrismaClient, type ResellerRow } from '@pactlab/db';
import {
  allModulesWatched,
  attemptExpired,
  attributesNewCustomers,
  candidateQuestions,
  drawExam,
  examEligibility,
  gradeExam,
  passMark,
  unlockedModules,
  type ExamBank,
  type TenantContext,
} from '@pactlab/domain';
import { parseVideoUrl } from '../../listings/video-url';
import { PRISMA } from '../../tokens';
import { RESELLER_SETTINGS, type ResellerSettings } from '../resellers.service';
import { bankSha256, loadBanks } from './banks';
import { certificatePdf } from './certificate-pdf';

const KIT_DIRECTORY = resolve(import.meta.dirname, '../../../assets/brand');
export const KIT_ASSETS = ['pactlab-logo.png', 'pactlab-icon.png'] as const;

const summaryView = (row: AttemptSummaryRow): ExamAttemptSummaryView => ({
  id: row.id,
  examVersion: row.examVersion,
  status: row.status,
  startedAt: row.startedAt.toISOString(),
  finishedAt: row.finishedAt?.toISOString() ?? null,
  score: row.score,
  total: row.total,
  passMark: row.passMark,
  restudy: row.restudy ?? [],
});

/**
 * Reseller certification (T-191, ADR 0073). The bank, with its answers, is read here and only here: a
 * candidate receives prompts and shuffled options, submits option positions, and gets back a score and the
 * sections to restudy. Grading is the deterministic engine in @pactlab/domain. The gate itself is in the
 * attribution path (app_reseller_tag_context), so a copied link or code from an uncertified reseller tags nobody.
 */
@Injectable()
export class CertificationService {
  private readonly banks: ReadonlyMap<number, ExamBank>;

  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    @Inject(RESELLER_SETTINGS) private readonly settings: ResellerSettings,
  ) {
    this.banks = settings.examBanks ?? loadBanks();
  }

  private now(): Date {
    return this.settings.clock?.() ?? new Date();
  }

  private async asOperator<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof OperatorRequiredError) throw new ForbiddenException();
      throw error;
    }
  }

  private async me(tenant: TenantContext): Promise<ResellerRow> {
    const row = await resellers.ofUser(this.prisma, tenant.userId);
    if (!row) throw new ForbiddenException({ code: 'NOT_A_RESELLER' });
    return row;
  }

  private bank(version: number | null): ExamBank {
    const bank = version === null ? undefined : this.banks.get(version);
    if (!bank) throw new ServiceUnavailableException({ code: 'EXAM_BANK_MISSING' });
    return bank;
  }

  private async state(resellerId: string) {
    await resellerCertification.expire(this.prisma, resellerId, this.now());
    const state = await resellerCertification.state(this.prisma, resellerId);
    if (!state) throw new NotFoundException();
    return state;
  }

  /** Whether a reseller may attribute new customers now (for the portal and registrations). */
  async commerceActive(resellerId: string): Promise<{ state: CertificationStateValue; certifiedVersion: number | null; commerceActive: boolean }> {
    const state = await resellerCertification.state(this.prisma, resellerId);
    const value = state?.state ?? 'IN_TRAINING';
    return { state: value, certifiedVersion: state?.certifiedVersion ?? null, commerceActive: attributesNewCustomers(value) };
  }

  // --- The reseller's onboarding ---------------------------------------------------------------

  async view(tenant: TenantContext): Promise<CertificationView> {
    const me = await this.me(tenant);
    const state = await this.state(me.id);
    const training = await resellerCertification.training(this.prisma, me.id);
    const watched = new Set(training.filter((row) => row.watchedAt).map((row) => row.module));
    const unlocked = new Set<number>(unlockedModules(watched));
    const attempts = await resellerCertification.attempts(this.prisma, me.id, 50);
    const bank = state.currentVersion === null ? null : (this.banks.get(state.currentVersion) ?? null);
    const eligibility = bank
      ? examEligibility({ state: state.state, certifiedVersion: state.certifiedVersion, currentVersion: state.currentVersion, watched, lastFailedAt: state.lastFailedAt, cooldownHours: bank.administration.cooldownHours, now: this.now() })
      : ({ ok: false, refusal: 'NO_EXAM_PUBLISHED', retryAt: null } as const);
    return {
      state: state.state,
      currentVersion: state.currentVersion,
      certifiedVersion: state.certifiedVersion,
      certifiedAt: state.certifiedAt?.toISOString() ?? null,
      commerceActive: attributesNewCustomers(state.state),
      modules: training.map((row) => ({
        module: row.module,
        unlocked: unlocked.has(row.module),
        watched: row.watchedAt !== null,
        watchedAt: row.watchedAt?.toISOString() ?? null,
        video: row.provider && row.embedId ? { provider: row.provider, embedId: row.embedId } : null,
      })),
      exam: bank
        ? {
            draw: bank.administration.draw,
            passMark: passMark(bank),
            timeLimitMinutes: bank.administration.timeLimitMinutes,
            cooldownHours: bank.administration.cooldownHours,
            eligible: eligibility.ok || state.openAttemptId !== null,
            refusal: state.openAttemptId !== null || eligibility.ok ? null : eligibility.refusal,
            retryAt: !eligibility.ok && eligibility.retryAt ? eligibility.retryAt.toISOString() : null,
            openAttemptId: state.openAttemptId,
          }
        : null,
      attempts: attempts.map(summaryView),
      certificateAvailable: state.certifiedVersion !== null && state.certifiedAt !== null && state.state !== 'REVOKED',
    };
  }

  /** The player's completion event, or the manual fallback. Module N+1 needs module N first. */
  async watched(tenant: TenantContext, module: number, via: 'PLAYER' | 'MANUAL'): Promise<{ watched: true }> {
    const me = await this.me(tenant);
    if (!(await resellerCertification.watched(this.prisma, tenant.userId, me.id, module, via, this.now()))) throw new UnprocessableEntityException({ code: 'MODULE_LOCKED' });
    return { watched: true };
  }

  /** Start (or continue) an attempt: a fresh stratified draw, shuffled; the clock starts now. */
  async start(tenant: TenantContext): Promise<ExamAttemptView> {
    const me = await this.me(tenant);
    const state = await this.state(me.id);
    if (state.openAttemptId) return this.attempt(tenant, state.openAttemptId);
    const bank = this.bank(state.currentVersion);
    const training = await resellerCertification.training(this.prisma, me.id);
    const watched = new Set(training.filter((row) => row.watchedAt).map((row) => row.module));
    const eligibility = examEligibility({ state: state.state, certifiedVersion: state.certifiedVersion, currentVersion: state.currentVersion, watched, lastFailedAt: state.lastFailedAt, cooldownHours: bank.administration.cooldownHours, now: this.now() });
    if (!eligibility.ok) throw new UnprocessableEntityException({ code: `EXAM_${eligibility.refusal}` });
    const draw = drawExam(bank, (n) => randomInt(n));
    const id = await resellerCertification.start(this.prisma, { userId: tenant.userId, resellerId: me.id, version: bank.version, draw, minutes: bank.administration.timeLimitMinutes, cooldownHours: bank.administration.cooldownHours, now: this.now() });
    if (!id) throw new UnprocessableEntityException({ code: allModulesWatched(watched) ? 'EXAM_UNAVAILABLE' : 'EXAM_MODULES_INCOMPLETE' });
    return this.attempt(tenant, id);
  }

  async attempt(tenant: TenantContext, attemptId: string): Promise<ExamAttemptView> {
    const me = await this.me(tenant);
    await resellerCertification.expire(this.prisma, me.id, this.now());
    const row = await resellerCertification.attempt(this.prisma, me.id, attemptId);
    if (!row) throw new NotFoundException();
    const bank = this.bank(row.examVersion);
    // Questions only while the attempt runs: a finished attempt's view is its result, never the draw again.
    return { id: row.id, examVersion: row.examVersion, status: row.status, deadlineAt: row.deadlineAt.toISOString(), questions: row.status === 'OPEN' ? candidateQuestions(bank, row.draw).map((question) => ({ ...question, options: [...question.options] })) : [] };
  }

  /** Grade on the server. The reply is the score and the sections to restudy, never the correct answers. */
  async submit(tenant: TenantContext, attemptId: string, answers: Record<string, number>): Promise<ExamAttemptSummaryView> {
    const me = await this.me(tenant);
    const row = await resellerCertification.attempt(this.prisma, me.id, attemptId);
    if (!row) throw new NotFoundException();
    if (row.status !== 'OPEN') throw new UnprocessableEntityException({ code: 'ATTEMPT_FINISHED' });
    const bank = this.bank(row.examVersion);
    const at = this.now();
    const expired = attemptExpired(row.deadlineAt, at);
    const drawn = new Set(row.draw.map((question) => question.questionId));
    const kept = Object.fromEntries(Object.entries(answers).filter(([id]) => drawn.has(id)));
    const result = gradeExam(bank, row.draw, kept, { expired });
    const status = expired ? 'EXPIRED' : result.passed ? 'PASSED' : 'FAILED';
    const finished = await resellerCertification.finish(this.prisma, { userId: tenant.userId, resellerId: me.id, attemptId, answers: kept, score: result.score, total: result.total, passMark: result.passMark, restudy: [...result.restudy], status, now: at });
    if (!finished) throw new UnprocessableEntityException({ code: 'ATTEMPT_FINISHED' });
    const summary = (await resellerCertification.attempts(this.prisma, me.id, 50)).find((attempt) => attempt.id === attemptId);
    if (!summary) throw new NotFoundException();
    return summaryView(summary);
  }

  /** The certificate: name, date and exam version, for a reseller who passed (and is not revoked). */
  async certificate(tenant: TenantContext): Promise<{ bytes: Uint8Array; fileName: string }> {
    const me = await this.me(tenant);
    const state = await this.state(me.id);
    if (state.certifiedVersion === null || !state.certifiedAt || !state.certifiedAttemptId || state.state === 'REVOKED') throw new ForbiddenException({ code: 'CERTIFICATION_REQUIRED' });
    const pdf = await certificatePdf({ name: me.name, certifiedAt: state.certifiedAt, examVersion: state.certifiedVersion, attemptId: state.certifiedAttemptId });
    return { bytes: pdf.bytes, fileName: `pactlab-reseller-certificate-v${state.certifiedVersion}.pdf` };
  }

  /** The co-marketing kit unlocks only while certified. */
  async kitAsset(tenant: TenantContext, asset: (typeof KIT_ASSETS)[number]): Promise<Buffer> {
    const me = await this.me(tenant);
    const state = await this.state(me.id);
    if (!attributesNewCustomers(state.state)) throw new ForbiddenException({ code: 'CERTIFICATION_REQUIRED' });
    return readFileSync(resolve(KIT_DIRECTORY, asset));
  }

  async kit(tenant: TenantContext): Promise<{ unlocked: boolean; assets: string[] }> {
    const me = await this.me(tenant);
    const { commerceActive } = await this.commerceActive(me.id);
    return { unlocked: commerceActive, assets: commerceActive ? [...KIT_ASSETS] : [] };
  }

  // --- Public: the referral link ---------------------------------------------------------------

  async codeActive(code: string): Promise<{ active: boolean }> {
    return { active: await resellerCertification.codeActive(this.prisma, code) };
  }

  // --- Operators (Kumar only) ------------------------------------------------------------------

  /** The version list and the bank map are not operator-gated in the database: check first. */
  private async requireOperator(tenant: TenantContext): Promise<void> {
    await resellerCertification.adminPage(this.prisma, tenant.userId, null, { limit: 1 });
  }

  async overview(tenant: TenantContext) {
    return this.asOperator(async () => {
      await this.requireOperator(tenant);
      const published = await resellerCertification.versions(this.prisma);
      const current = published[0]?.version ?? null;
      const videos = await resellerCertification.training(this.prisma, '00000000-0000-0000-0000-000000000000');
      return {
        published: published.map((row) => ({ version: row.version, publishedAt: row.publishedAt.toISOString(), matchesRepo: this.banks.has(row.version) && bankSha256(this.banks.get(row.version) as ExamBank) === row.bankSha256 })),
        /** Bank versions in the repo not yet published: the next one can be. */
        available: [...this.banks.keys()].filter((version) => current === null || version > current).sort((a, b) => a - b),
        videos: videos.map((row) => ({ module: row.module, video: row.provider && row.embedId ? { provider: row.provider, embedId: row.embedId } : null })),
      };
    });
  }

  async publish(tenant: TenantContext, version: number): Promise<{ published: number; recertRequired: number }> {
    return this.asOperator(async () => {
      await this.requireOperator(tenant);
      const bank = this.banks.get(version);
      if (!bank) throw new UnprocessableEntityException({ code: 'EXAM_BANK_MISSING' });
      const moved = await resellerCertification.publish(this.prisma, tenant.userId, version, bankSha256(bank), this.now());
      if (moved === null) throw new UnprocessableEntityException({ code: 'EXAM_VERSION_NOT_NEXT' });
      return { published: version, recertRequired: moved };
    });
  }

  async list(tenant: TenantContext, query: { state?: CertificationStateValue; cursor?: string; limit: number }) {
    return this.asOperator(async () => {
      const page = await resellerCertification.adminPage(this.prisma, tenant.userId, query.state ?? null, query);
      return {
        ...page,
        items: page.items.map((row) => ({ ...row, certifiedAt: row.certifiedAt?.toISOString() ?? null, lastAt: row.lastAt?.toISOString() ?? null })),
      };
    });
  }

  async attemptsFor(tenant: TenantContext, resellerId: string): Promise<Pick<Page<ExamAttemptSummaryView>, 'items'>> {
    return this.asOperator(async () => ({ items: (await resellerCertification.attemptsForOperator(this.prisma, tenant.userId, resellerId, 50)).map(summaryView) }));
  }

  async set(tenant: TenantContext, resellerId: string, action: 'REVOKE' | 'REINSTATE' | 'EXEMPT', reason: string): Promise<{ state: CertificationStateValue }> {
    return this.asOperator(async () => {
      const state = await resellerCertification.set(this.prisma, tenant.userId, resellerId, action, reason, this.now());
      if (!state) throw new UnprocessableEntityException({ code: `CERTIFICATION_${action}_REFUSED` });
      return { state };
    });
  }

  async setVideo(tenant: TenantContext, module: number, url: string | null): Promise<{ saved: true }> {
    return this.asOperator(async () => {
      await this.requireOperator(tenant);
      const parsed = url === null ? null : parseVideoUrl(url);
      if (url !== null && !parsed) throw new UnprocessableEntityException({ code: 'VIDEO_URL_UNSUPPORTED' });
      if (!(await resellerCertification.setVideo(this.prisma, tenant.userId, module, parsed ? { provider: parsed.provider, embedId: parsed.id } : null, this.now()))) throw new NotFoundException();
      return { saved: true };
    });
  }
}
