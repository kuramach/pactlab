import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { publicAiRouting, scorecardDate } from '@pactlab/ai/public-routing';
import type { PublicAiRouting } from '@pactlab/contracts';

/**
 * Node only (the build step and its test): how Pactlab routes AI, from the routing registry and the model scorecard's
 * date (T-214k). The page itself reads the JSON this writes, so the registry's code never ships to the browser.
 */
export const SCORECARD_DOC = fileURLToPath(new URL('../../../docs/model-scorecard.md', import.meta.url));

export function deriveAiRouting(doc: string = readFileSync(SCORECARD_DOC, 'utf8')): PublicAiRouting {
  return publicAiRouting({ scorecardDate: scorecardDate(doc) });
}
