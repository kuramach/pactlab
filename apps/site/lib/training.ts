import series from '../../../training/series.json';
import core1 from '../../../training/core-1-run-your-first-pact/video.json';
import { pilotApproved, seriesProblems, transcriptSections, videoProblems, type Series, type SeriesEntry, type Track, type Video } from '../../../training/pipeline/core';

export type { SeriesEntry };

/**
 * Pactlab Academy on pactlab.ai/training (T-090): the series index from the committed
 * production sources (`training/`), and each published video with its captions, chapters
 * and transcript. Videos are hosted here only, never on a third-party platform.
 */
export const TRAINING_SERIES = series as unknown as Series;

/** Every committed script, by video id: the transcript is the script, word for word. */
export const TRAINING_SCRIPTS: Readonly<Record<string, Video>> = { [core1.id]: core1 as unknown as Video };

// JSON is checked when the site builds: a broken catalog or script never ships.
const problems = [...seriesProblems(TRAINING_SERIES), ...Object.values(TRAINING_SCRIPTS).flatMap((video) => videoProblems(video).map((problem) => `${video.id}: ${problem}`))];
if (problems.length) throw new Error(`training/ has problems:\n- ${problems.join('\n- ')}`);

/**
 * Pilot first (Kumar, 2026-11-29): until he approves Core 1, the page is reachable by URL only,
 * never indexed, and stays out of the sitemap and llms.txt.
 */
export const TRAINING_LISTED = pilotApproved(TRAINING_SERIES);

export const TRAINING_PAGE = {
  title: 'Pactlab Academy',
  description: 'Training videos for Pactlab: the core path through the platform, then one video per industry pack. Each is the real product on synthetic demo data, with captions, chapters and a transcript.',
  syntheticNote: 'Every company, figure and person on screen is synthetic demo data. No customer deal appears in any video.',
} as const;

export const TRACKS: readonly { readonly track: Track; readonly title: string; readonly body: string }[] = [
  { track: 'core', title: 'Core path', body: 'Teach the platform once, in order: the whole loop, then evidence, findings, valuation and terms.' },
  { track: 'pack', title: 'Industry packs', body: 'One video per pack, in the same five parts: the deal, its evidence, its signature findings, a worked pass and the pitfalls.' },
  { track: 'founder', title: 'For founders', body: 'Getting diligenced: what an investor will find first, and how to run your raise.' },
];

/** The customer series: the operator short is for Pactlab's own use and is never listed. */
export const trackEntries = (track: Track): readonly SeriesEntry[] =>
  TRAINING_SERIES.entries.filter((entry) => entry.track === track).sort((a, b) => a.order - b.order);

export const isPublished = (entry: SeriesEntry): entry is SeriesEntry & { media: NonNullable<SeriesEntry['media']> } => entry.status === 'published' && entry.media !== undefined;

/** Where a published video's files live: a versioned folder on the site's own CloudFront. */
export function mediaUrls(entry: SeriesEntry) {
  if (!isPublished(entry)) return null;
  const base = `/training/media/${entry.id}/${entry.media.version}`;
  return { video: `${base}/video.mp4`, captions: `${base}/captions.vtt`, chapters: `${base}/chapters.vtt`, poster: `${base}/poster.jpg` };
}

export const transcriptOf = (entry: SeriesEntry) => {
  const script = TRAINING_SCRIPTS[entry.id];
  return script ? transcriptSections(script) : null;
};

export const minutesLabel = (entry: SeriesEntry) =>
  entry.media ? `${Math.max(1, Math.round(entry.media.durationSeconds / 60))} min` : `${entry.minutes[0]}–${entry.minutes[1]} min`;
