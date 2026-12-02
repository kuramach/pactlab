import { z } from 'zod';

/**
 * The Pactlab Rinse release feed (T-178c). The release pipeline (T-178b,
 * ADR 0059) publishes it; the download page reads it at build time. Nothing
 * here invents a release: with no feed, or a feed that fails its schema, the
 * page says the installers are not published yet.
 */
export const RINSE_PLATFORMS = ['macos-arm64', 'macos-x64', 'windows-x64', 'linux-x64'] as const;
export type RinsePlatform = (typeof RINSE_PLATFORMS)[number];

const asset = z.strictObject({
  platform: z.enum(RINSE_PLATFORMS),
  /** An https address: an installer is never offered over a plain link. */
  url: z.url().refine((value) => value.startsWith('https://'), 'installer links must be https'),
  sha256: z.string().regex(/^[0-9a-f]{64}$/, 'a lower-case SHA-256 hex digest'),
  sizeBytes: z.number().int().positive().optional(),
  /** False for a build without a signing identity: the page says so. */
  signed: z.boolean(),
  /** The oldest operating-system version this build runs on, as the release states it. */
  minimumOs: z.string().min(1).optional(),
});

const release = z.strictObject({
  version: z.string().regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/, 'a semantic version'),
  publishedAt: z.iso.datetime(),
  /** Plain English lines, one change each. */
  notes: z.array(z.string().min(1)).max(50),
  assets: z.array(asset).min(1),
});

export const releaseFeedSchema = z.strictObject({
  schema: z.literal('pactlab-rinse-releases'),
  version: z.literal(1),
  releases: z.array(release),
});

export type RinseRelease = z.infer<typeof release>;
export type RinseAsset = z.infer<typeof asset>;

const compare = (a: string, b: string): number => {
  const parts = (value: string) => (value.split(/[-+]/)[0] ?? '').split('.').map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let index = 0; index < 3; index += 1) if (x[index] !== y[index]) return (x[index] ?? 0) - (y[index] ?? 0);
  return 0;
};

/** The releases the feed lists, newest first; null when the feed is absent or does not parse. */
export function parseReleaseFeed(raw: unknown): readonly RinseRelease[] | null {
  const parsed = releaseFeedSchema.safeParse(raw);
  if (!parsed.success) return null;
  const releases = parsed.data.releases.filter((entry, index, all) => all.findIndex((other) => other.version === entry.version) === index);
  return releases.sort((a, b) => compare(b.version, a.version));
}

/** Read the feed at `url` (build time). Any failure is an empty list: the page shows its "not published yet" state. */
export async function loadRinseReleases(url: string | undefined = process.env['RINSE_RELEASES_URL'], fetcher: typeof fetch = fetch): Promise<readonly RinseRelease[]> {
  if (!url?.trim()) return [];
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return [];
    return parseReleaseFeed(await response.json()) ?? [];
  } catch {
    return [];
  }
}

/** One asset per platform from the newest release that has one, so a platform missing from the latest build still offers its last installer. */
export function latestByPlatform(releases: readonly RinseRelease[]): Readonly<Partial<Record<RinsePlatform, { release: RinseRelease; asset: RinseAsset }>>> {
  const out: Partial<Record<RinsePlatform, { release: RinseRelease; asset: RinseAsset }>> = {};
  for (const entry of releases) {
    for (const item of entry.assets) out[item.platform] ??= { release: entry, asset: item };
  }
  return out;
}

export const formatMegabytes = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/**
 * What the help chat knows about Rinse beyond the page's own words (T-212): the facts of ADR 0058 and ADR 0059
 * that a seller or preparer asks about. Public product description only; the support corpus is generated from it.
 */
export const RINSE_HELP = {
  title: 'Pactlab Rinse: the free desktop app that prepares deal documents',
  what: 'Pactlab Rinse is a free desktop app for macOS, Windows and Linux. It is the document-prep bench: you open the folder of deal documents on your own computer, Rinse converts, checks and completes the set, and you hand over one finished folder. Download it at pactlab.ai/rinse.',
  who: 'Pactlab Rinse is for sellers and the people who prepare a sale’s documents (preparers). It is not a paid seat and has no separate billing: downloading and using it is free. You sign in with a free Pactlab preparer account, which gives no access to any pact. A buyer-side prep invite, a link to pactlab.ai/rinse, brings a preparer straight there and binds their set to that pact; an invite is single use and expires after 14 days.',
  download: 'Download Pactlab Rinse for free at pactlab.ai/rinse, for macOS (Apple Silicon or Intel), Windows or Linux. Each installer is listed with its release notes and SHA-256 checksum, and says whether it is signed. If no release is listed yet, the page says the installers are not published yet.',
  does: 'Rinse converts each file on your computer into a canonical PDF with page anchors; originals are never changed and the copies sit beside them in a folder called rinsed. It checks for corrupt files, legacy formats, duplicates and near-duplicates, and pages with no text layer (scans) that need OCR. It compares the set against the pack’s expected-document list, so you see which documents a buyer will ask for and what is missing. A conversion audit re-reads each original independently and compares figures, dates, names, page counts and whether tables foot; a conversion mismatch blocks ready until it is fixed. Spreadsheets and statements are not flattened to PDF: they travel as they are. The finished folder carries a pactlab-manifest.json that lists every document, its checks and the gaps.',
  handEntries: 'When a document the buyer expects does not exist, you can type the details in by hand, add the file, or note why it does not exist. A hand entry is stamped “Hand-sourced” with who entered it, their organization and the date, and stays editable until upload. It closes the completeness gap but is never documentary evidence: when the set is brought into a pact it becomes a seller claim, labelled unverified and “Pactlab Rinse; not documentary evidence”, never a verified document.',
  noUpload: 'Rinse does not upload your documents to Pactlab. Your files leave your computer only when you choose where the finished folder goes: your own folder, or your own Google Drive, OneDrive or Box, signed in with that provider separately from your Pactlab login. Pactlab needs no access to your storage. The only data that leaves earlier is an AI step, such as classifying a document or reading a scanned page, and only when you are online and signed in.',
  intoAPact: 'Rinse never pushes anything into a deal. After the preparer saves the finished set to a folder or drive, the person on the pact’s side connects that folder as a document source on the pact’s Documents page and syncs it: injection is always their act. On sync the manifest is checked, every file is matched to its recorded SHA-256 and anything unlisted or changed since the rinse is refused; the preparer’s classification is only a proposal.',
} as const;
