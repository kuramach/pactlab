import { readFileSync } from 'node:fs';
import { PUBLIC_AI_JOBS, publicAiRoutingSchema } from '@pactlab/contracts';
import { describe, expect, it } from 'vitest';
import { JOB_MODEL_MAP, JOB_TYPES, type JobDefinition, type JobType } from './jobs';
import { DEFAULT_ANTHROPIC_ROUTES } from './models';
import { PUBLIC_BOARDS, PUBLIC_JOB_OF, publicAiRouting, scorecardDate } from './public-routing';
import { SCORECARD_AS_OF } from './scorecard';

const DOC = readFileSync(new URL('../../../docs/model-scorecard.md', import.meta.url), 'utf8');

describe('the routing registry in public words (T-214k)', () => {
  it('places every registry job, and every public job has one behind it', () => {
    for (const job of JOB_TYPES) expect(PUBLIC_AI_JOBS).toContain(PUBLIC_JOB_OF[job]);
    expect(new Set(Object.values(PUBLIC_JOB_OF))).toEqual(new Set(PUBLIC_AI_JOBS));
    const routing = publicAiRouting({ scorecardDate: '2026-12-02' });
    expect(routing.jobs.map((job) => job.id)).toEqual([...PUBLIC_AI_JOBS]);
    expect(routing.jobs.every((job) => job.fallback)).toBe(true);
  });

  it('says where the models run from the routes the registry ships', () => {
    const routing = publicAiRouting({ scorecardDate: '2026-12-02' });
    expect(routing).toMatchObject({ claudeRunsOn: 'AWS_BEDROCK', usDataResidency: true, otherProviders: ['OpenAI', 'Google'], families: ['Claude', 'GPT', 'Gemini'] });
    expect(publicAiRouting({ scorecardDate: '2026-12-02', claudeRoutes: DEFAULT_ANTHROPIC_ROUTES })).toMatchObject({ claudeRunsOn: 'ANTHROPIC_API', usDataResidency: false });
    // A registry of Claude lanes only names only Claude.
    const claudeOnly = {} as Record<JobType, JobDefinition>;
    for (const job of JOB_TYPES) claudeOnly[job] = { ...JOB_MODEL_MAP[job], lanes: JOB_MODEL_MAP[job].lanes.filter((lane) => lane.kind === 'claude') };
    expect(publicAiRouting({ scorecardDate: '2026-12-02', jobs: claudeOnly })).toMatchObject({ otherProviders: [], families: ['Claude'] });
  });

  it('a job with one lane has no fallback', () => {
    const single = { ...JOB_MODEL_MAP, support_chat: { ...JOB_MODEL_MAP.support_chat, lanes: JOB_MODEL_MAP.support_chat.lanes.slice(0, 1) } };
    expect(publicAiRouting({ scorecardDate: '2026-12-02', jobs: single }).jobs.find((job) => job.id === 'quick_tasks')?.fallback).toBe(false);
  });

  it('carries no model ID, key, price or score, and the schema refuses anything more', () => {
    const text = JSON.stringify(publicAiRouting({ scorecardDate: '2026-12-02' }));
    expect(text).not.toMatch(/anthropic\.|claude-|gpt-\d|gemini-\d|us\.|\$|%|secret|arn:/i);
    expect(() => publicAiRoutingSchema.parse({ ...publicAiRouting({ scorecardDate: '2026-12-02' }), modelId: 'gpt-5.5' })).toThrow();
    for (const board of PUBLIC_BOARDS) expect(board.url).toMatch(/^https:\/\//);
  });

  it('reads the scorecard’s date from the doc, the same date the scorecard data carries', () => {
    expect(scorecardDate('**Date:** December 2, 2026 · **Status:** prior')).toBe('2026-12-02');
    expect(scorecardDate('**Date:** March 15, 2027')).toBe('2027-03-15');
    expect(() => scorecardDate('no date here')).toThrow();
    expect(() => scorecardDate('**Date:** Smarch 2, 2026')).toThrow();
    expect(scorecardDate(DOC)).toBe(SCORECARD_AS_OF);
  });
});
