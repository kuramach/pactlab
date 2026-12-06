import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveAiRouting } from '../lib/ai-routing-source';

/**
 * Every site build (T-214k): read the routing registry and the model scorecard's date into lib/ai-routing.json before
 * `next build`, so "How Pactlab routes AI" says only what the registry ships. A scorecard with no date fails the build.
 */
const out = join(dirname(fileURLToPath(import.meta.url)), '../lib/ai-routing.json');
const routing = deriveAiRouting();
process.stdout.write(`ai routing: ${routing.jobs.length} jobs, scorecard of ${routing.scorecardDate}\n`);
await writeFile(out, `${JSON.stringify(routing, null, 2)}\n`);
