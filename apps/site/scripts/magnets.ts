import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMagnetPdf, MAGNET_FILES } from '../lib/magnets';

/** `pnpm --filter @pactlab/site magnets` (and every site build): the guides into public/downloads/ (T-088). */
const out = join(dirname(fileURLToPath(import.meta.url)), '../public/downloads');
await mkdir(out, { recursive: true });
for (const { magnet, file } of MAGNET_FILES) {
  const { bytes } = await buildMagnetPdf(magnet);
  await writeFile(join(out, file), bytes);
  process.stdout.write(`wrote public/downloads/${file} (${bytes.length} bytes)\n`);
}
