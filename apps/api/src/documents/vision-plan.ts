import { NO_VISION, type DocumentVisionState } from './documents.types';
import type { ExtractedPage } from './extraction';

/** T-121: what to read from images for a new document (NONE when nothing, SKIPPED when it is excluded from AI). */
export function visionPlan(pages: readonly ExtractedPage[], excluded: boolean): DocumentVisionState {
  const total = pages.filter((page) => page.vision).length;
  if (total === 0) return NO_VISION;
  return { ...NO_VISION, status: excluded ? 'SKIPPED' : 'PENDING', pagesTotal: total };
}
