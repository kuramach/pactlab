/**
 * The training-video pipeline's pure core (T-090): the series and video shapes, their
 * validation, and everything derived from a script plus its narration timings — the
 * timeline, WebVTT captions and chapters, MP4 chapter metadata and the transcript.
 *
 * No dependencies and no I/O, so the same code runs in `scripts/training/*.ts` (Node's
 * type stripping) and in the site's build and tests. Type-only TypeScript: no enums.
 */

export type Track = 'core' | 'pack' | 'founder' | 'operator';

/** planned -> scripted -> narrated -> rendered -> approved -> published. */
export type Status = 'planned' | 'scripted' | 'narrated' | 'rendered' | 'approved' | 'published';

export const STATUSES: readonly Status[] = ['planned', 'scripted', 'narrated', 'rendered', 'approved', 'published'];

/** A rendered file on the site's CloudFront, under `/training/media/<id>/<version>/`. */
export interface PublishedMedia {
  /** The render's version folder: `v<n>`, bumped on every re-render. */
  readonly version: string;
  /** The Pactlab release (tag or commit) the screens were captured from. */
  readonly productVersion: string;
  readonly durationSeconds: number;
  readonly mp4Bytes: number;
  readonly mp4Sha256: string;
}

export interface SeriesEntry {
  readonly id: string;
  readonly track: Track;
  /** Position within its track. */
  readonly order: number;
  readonly title: string;
  readonly summary: string;
  /** The pack's company type, for pack videos. */
  readonly pack?: string;
  /** The synthetic demo pact the video is produced against. */
  readonly demoPact: string;
  readonly minutes: readonly [number, number];
  readonly status: Status;
  /** Only once Kumar has approved the render. */
  readonly media?: PublishedMedia;
}

export interface Series {
  readonly series: string;
  readonly entries: readonly SeriesEntry[];
}

/** How to find an element on a real app screen: user-facing, like the e2e locators. */
export interface Locator {
  readonly role?: string;
  readonly name?: string;
  readonly text?: string;
  readonly label?: string;
}

export type Action = { readonly fill: { readonly label: string; readonly value: string } } | { readonly check: { readonly label: string } } | { readonly click: Locator };

export interface Callout {
  readonly target: Locator;
  /** A short label beside the outline; most callouts need none. */
  readonly note?: string;
}

export interface Card {
  readonly layout: 'title' | 'statement' | 'loop' | 'steps' | 'end';
  readonly eyebrow?: string;
  readonly heading: string;
  readonly body?: string;
  readonly items?: readonly string[];
}

export type Shot =
  | { readonly kind: 'card'; readonly card: Card }
  | {
      readonly kind: 'screen';
      /** An app path; `{pact}` is the demo pact's id. Never a full URL. */
      readonly path: string;
      /** The demo pact to open; must be a synthetic one. */
      readonly pact?: string;
      readonly actions?: readonly Action[];
      /** Scrolled into view before the capture. */
      readonly focus?: Locator;
      readonly callouts?: readonly Callout[];
    };

export interface Segment {
  readonly id: string;
  readonly chapter: string;
  /** Spoken exactly as written, and the captions and transcript are this text. */
  readonly narration: string;
  readonly shot: Shot;
}

export interface Video {
  readonly id: string;
  readonly title: string;
  readonly demoPact: string;
  readonly chapters: readonly { readonly id: string; readonly title: string }[];
  readonly segments: readonly Segment[];
}

/** The narration pace the voice settings are tuned to, for length estimates before narration exists. */
export const WORDS_PER_MINUTE = 150;
/** Silence before and after each segment's narration, so cuts never clip a word. */
export const LEAD_SECONDS = 0.5;
export const TAIL_SECONDS = 0.7;
/** Captions: two lines of at most 42 characters, at most 7 seconds on screen. */
export const CAPTION_LINE = 42;
export const CAPTION_MAX_SECONDS = 7;
/** One request's worth of text, well under the model's limit, so each segment re-renders alone. */
export const MAX_SEGMENT_CHARACTERS = 900;

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Training is produced against demo pacts only: their names say so. */
export const isSyntheticPact = (name: string) => name.trim().endsWith('(synthetic)');
/** Capture is read-only: a shot may navigate and fill a form, never commit anything. */
const WRITE_VERBS = /\b(start|accept|reject|approve|submit|delete|remove|run|re-run|save|sign|send|invite|import|upload|record|confirm|publish|close)\b/i;
const PLACEHOLDER = /\b(TODO|TBD|FIXME|lorem)\b|\[\[|\]\]/i;

export const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
/** Narration at the series pace plus each segment's lead and tail silence. */
export const estimatedMinutes = (video: Video) =>
  video.segments.reduce((sum, segment) => sum + wordCount(segment.narration) / WORDS_PER_MINUTE + (LEAD_SECONDS + TAIL_SECONDS) / 60, 0);

const locatorProblems = (where: string, locator: Locator) => (locator.role || locator.text || locator.label ? [] : [`${where}: a locator needs a role, text or label`]);

/** Every way a video script can be wrong; empty means it can be narrated and captured. */
export function videoProblems(video: Video): string[] {
  const problems: string[] = [];
  if (!ID.test(video.id)) problems.push(`id "${video.id}" is not kebab-case`);
  if (!isSyntheticPact(video.demoPact)) problems.push(`demo pact "${video.demoPact}" is not a synthetic demo pact`);
  const chapterIds = video.chapters.map((chapter) => chapter.id);
  if (new Set(chapterIds).size !== chapterIds.length) problems.push('chapter ids repeat');
  if (video.segments.length === 0) problems.push('no segments');

  const seen = new Set<string>();
  let chapterIndex = 0;
  for (const segment of video.segments) {
    const where = `segment ${segment.id}`;
    if (!ID.test(segment.id)) problems.push(`${where}: id is not kebab-case`);
    if (seen.has(segment.id)) problems.push(`${where}: id repeats`);
    seen.add(segment.id);
    const index = chapterIds.indexOf(segment.chapter);
    if (index === -1) problems.push(`${where}: unknown chapter "${segment.chapter}"`);
    else if (index < chapterIndex) problems.push(`${where}: chapter "${segment.chapter}" is out of order`);
    else chapterIndex = index;
    const text = segment.narration.trim();
    if (!text) problems.push(`${where}: no narration`);
    if (text !== segment.narration) problems.push(`${where}: narration has leading or trailing space`);
    if (segment.narration.length > MAX_SEGMENT_CHARACTERS) problems.push(`${where}: narration over ${MAX_SEGMENT_CHARACTERS} characters; split the segment`);
    if (PLACEHOLDER.test(segment.narration)) problems.push(`${where}: narration has a placeholder`);
    const shot = segment.shot;
    if (shot.kind === 'card') {
      if (!shot.card.heading.trim()) problems.push(`${where}: card has no heading`);
      continue;
    }
    if (!shot.path.startsWith('/') || shot.path.startsWith('//') || /^[a-z]+:/i.test(shot.path)) problems.push(`${where}: path must be an app path, not a URL`);
    if (shot.path.includes('{pact}') && !shot.pact) problems.push(`${where}: path needs a pact`);
    if (shot.pact && !isSyntheticPact(shot.pact)) problems.push(`${where}: pact "${shot.pact}" is not a synthetic demo pact`);
    for (const action of shot.actions ?? []) {
      if ('click' in action) {
        problems.push(...locatorProblems(`${where} click`, action.click));
        const name = action.click.name ?? action.click.text ?? '';
        if (WRITE_VERBS.test(name)) problems.push(`${where}: clicking "${name}" would change data; capture is read-only`);
      }
    }
    if (shot.focus) problems.push(...locatorProblems(`${where} focus`, shot.focus));
    for (const callout of shot.callouts ?? []) problems.push(...locatorProblems(`${where} callout`, callout.target));
  }
  for (const chapter of video.chapters) if (!video.segments.some((segment) => segment.chapter === chapter.id)) problems.push(`chapter "${chapter.id}" has no segments`);
  return problems;
}

export function seriesProblems(series: Series): string[] {
  const problems: string[] = [];
  const ids = series.entries.map((entry) => entry.id);
  if (new Set(ids).size !== ids.length) problems.push('series ids repeat');
  for (const entry of series.entries) {
    if (!ID.test(entry.id)) problems.push(`${entry.id}: id is not kebab-case`);
    if (!STATUSES.includes(entry.status)) problems.push(`${entry.id}: unknown status "${entry.status}"`);
    if (!isSyntheticPact(entry.demoPact)) problems.push(`${entry.id}: demo pact "${entry.demoPact}" is not synthetic`);
    if (entry.media && entry.status !== 'published') problems.push(`${entry.id}: media is listed but the video is not published`);
    if (entry.status === 'published' && !entry.media) problems.push(`${entry.id}: published without media`);
    if (entry.track === 'pack' && !entry.pack) problems.push(`${entry.id}: a pack video names its pack`);
  }
  for (const track of ['core', 'pack', 'founder', 'operator'] as const) {
    const orders = series.entries.filter((entry) => entry.track === track).map((entry) => entry.order);
    if (new Set(orders).size !== orders.length) problems.push(`${track}: orders repeat`);
  }
  return problems;
}

/** The pilot gate: nothing past Core 1 is produced until Core 1 is approved. */
export function pilotApproved(series: Series): boolean {
  const pilot = series.entries.find((entry) => entry.track === 'core' && entry.order === 1);
  return pilot !== undefined && (pilot.status === 'approved' || pilot.status === 'published');
}

// ---- Narration timings ---------------------------------------------------------------

/** What ElevenLabs returns for the text sent (`alignment`, original text, not normalized). */
export interface Alignment {
  readonly characters: readonly string[];
  readonly character_start_times_seconds: readonly number[];
  readonly character_end_times_seconds: readonly number[];
}

/** A segment's narration as `scripts/narrate.sh` wrote it, beside its audio. */
export interface Narration {
  readonly text: string;
  readonly voice: VoiceSettings;
  readonly alignment: Alignment;
}

export interface VoiceSettings {
  readonly voiceId: string;
  readonly modelId: string;
  readonly outputFormat: string;
  readonly seed: number;
  readonly settings: { readonly stability: number; readonly similarity_boost: number; readonly style: number; readonly use_speaker_boost: boolean; readonly speed: number };
}

/** Why a segment's audio cannot be used as it is; null when it matches the script and the voice. */
export function staleNarration(segment: Segment, narration: Narration | null, voice: VoiceSettings): string | null {
  if (!narration) return 'not narrated';
  if (narration.text !== segment.narration) return 'the script changed since it was narrated';
  if (JSON.stringify(narration.voice) !== JSON.stringify(voice)) return 'the voice settings changed since it was narrated';
  if (narration.alignment.characters.join('') !== narration.text) return 'the timings do not match the text';
  return null;
}

export interface TimedSegment {
  readonly id: string;
  readonly chapter: string;
  /** The segment's shot is on screen from start to end. */
  readonly start: number;
  readonly end: number;
  /** Where its narration audio begins. */
  readonly audioStart: number;
}

/** Each segment lasts its narration plus the lead and tail silences, back to back. */
export function timeline(video: Video, audioSeconds: Readonly<Record<string, number>>): TimedSegment[] {
  let clock = 0;
  return video.segments.map((segment) => {
    const audio = audioSeconds[segment.id];
    if (audio === undefined || !(audio > 0)) throw new Error(`no narration length for segment ${segment.id}`);
    const start = clock;
    clock = round(start + LEAD_SECONDS + audio + TAIL_SECONDS);
    return { id: segment.id, chapter: segment.chapter, start, end: clock, audioStart: round(start + LEAD_SECONDS) };
  });
}

const round = (seconds: number) => Math.round(seconds * 1000) / 1000;

/** Sentences, then word runs that fit two caption lines. Returns [start, end) character ranges. */
export function cueRanges(text: string, maxCharacters = CAPTION_LINE * 2): [number, number][] {
  const ranges: [number, number][] = [];
  const sentences = /[^.!?]+(?:[.!?]+["”’)]*|$)/g;
  for (const match of text.matchAll(sentences)) {
    let from = match.index;
    const to = from + match[0].length;
    while (from < to && text[from] === ' ') from++;
    let start = from;
    while (start < to) {
      let end = to;
      if (trimmedLength(text, start, end) > maxCharacters) {
        end = text.lastIndexOf(' ', start + maxCharacters);
        if (end <= start) end = start + maxCharacters;
      }
      ranges.push([start, trimEnd(text, start, end)]);
      start = end;
      while (start < to && text[start] === ' ') start++;
    }
  }
  return ranges.filter(([start, end]) => end > start);
}

const trimEnd = (text: string, start: number, end: number) => {
  let at = end;
  while (at > start && /\s/.test(text[at - 1] ?? '')) at--;
  return at;
};
const trimmedLength = (text: string, start: number, end: number) => trimEnd(text, start, end) - start;

/** Balance one cue onto at most two lines, breaking at the space nearest the middle. */
export function wrapCue(text: string, line = CAPTION_LINE): string {
  if (text.length <= line) return text;
  const middle = text.length / 2;
  let best = -1;
  for (let at = text.indexOf(' '); at !== -1; at = text.indexOf(' ', at + 1)) if (best === -1 || Math.abs(at - middle) < Math.abs(best - middle)) best = at;
  return best === -1 ? text : `${text.slice(0, best)}\n${text.slice(best + 1)}`;
}

export interface Cue {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** A segment's captions, timed to the words as spoken. */
export function segmentCues(narration: Narration, audioStart: number): Cue[] {
  const { alignment, text } = narration;
  return cueRanges(text).flatMap(([from, to]) => {
    const start = alignment.character_start_times_seconds[from];
    const end = alignment.character_end_times_seconds[to - 1];
    if (start === undefined || end === undefined) throw new Error('timings shorter than the text');
    // A cue longer than the limit is split evenly by words rather than held on screen.
    const words = text.slice(from, to);
    const pieces = Math.max(1, Math.ceil((end - start) / CAPTION_MAX_SECONDS));
    if (pieces === 1) return [{ start: round(audioStart + start), end: round(audioStart + end), text: wrapCue(words) }];
    const parts = splitWords(words, pieces);
    let offset = from;
    return parts.map((part) => {
      const partStart = alignment.character_start_times_seconds[offset] ?? start;
      const partEnd = alignment.character_end_times_seconds[offset + part.length - 1] ?? end;
      offset += part.length + 1;
      return { start: round(audioStart + partStart), end: round(audioStart + partEnd), text: wrapCue(part) };
    });
  });
}

function splitWords(text: string, pieces: number): string[] {
  const words = text.split(' ');
  const size = Math.ceil(words.length / pieces);
  const parts: string[] = [];
  for (let at = 0; at < words.length; at += size) parts.push(words.slice(at, at + size).join(' '));
  return parts;
}

/** HH:MM:SS.mmm, as WebVTT requires. */
export function vttTime(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  const pad = (value: number, width = 2) => String(value).padStart(width, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}.${pad(ms % 1000, 3)}`;
}

export function captionsVtt(video: Video, timed: readonly TimedSegment[], narrations: Readonly<Record<string, Narration>>): string {
  const cues = timed.flatMap((segment) => {
    const narration = narrations[segment.id];
    if (!narration) throw new Error(`no narration for segment ${segment.id}`);
    return segmentCues(narration, segment.audioStart);
  });
  return ['WEBVTT', `NOTE ${video.title} — captions from the committed script`, '', ...cues.flatMap((cue, index) => [String(index + 1), `${vttTime(cue.start)} --> ${vttTime(cue.end)}`, cue.text, ''])].join('\n');
}

export interface TimedChapter {
  readonly id: string;
  readonly title: string;
  readonly start: number;
  readonly end: number;
}

export function chapters(video: Video, timed: readonly TimedSegment[]): TimedChapter[] {
  return video.chapters.map((chapter) => {
    const inside = timed.filter((segment) => segment.chapter === chapter.id);
    const first = inside[0];
    const last = inside[inside.length - 1];
    if (!first || !last) throw new Error(`chapter ${chapter.id} has no segments`);
    return { id: chapter.id, title: chapter.title, start: first.start, end: last.end };
  });
}

export function chaptersVtt(video: Video, timed: readonly TimedSegment[]): string {
  return ['WEBVTT', `NOTE ${video.title} — chapters`, '', ...chapters(video, timed).flatMap((chapter) => [chapter.id, `${vttTime(chapter.start)} --> ${vttTime(chapter.end)}`, chapter.title, ''])].join('\n');
}

/** FFMETADATA1 chapters, embedded in the MP4 so players and LMS packages show them. */
export function ffmetadata(video: Video, timed: readonly TimedSegment[]): string {
  const escape = (value: string) => value.replace(/[=;#\\\n]/g, (character) => `\\${character}`);
  return [
    ';FFMETADATA1',
    `title=${escape(video.title)}`,
    'artist=Pactlab',
    ...chapters(video, timed).flatMap((chapter) => ['', '[CHAPTER]', 'TIMEBASE=1/1000', `START=${Math.round(chapter.start * 1000)}`, `END=${Math.round(chapter.end * 1000)}`, `title=${escape(chapter.title)}`]),
    '',
  ].join('\n');
}

const clock = (seconds: number) => {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** The transcript by chapter: the script, word for word, with chapter start times once rendered. */
export function transcriptSections(video: Video, timed?: readonly TimedSegment[]): { title: string; start: string | null; paragraphs: string[] }[] {
  const starts = timed ? new Map(chapters(video, timed).map((chapter) => [chapter.id, clock(chapter.start)])) : null;
  return video.chapters.map((chapter) => ({
    title: chapter.title,
    start: starts?.get(chapter.id) ?? null,
    paragraphs: video.segments.filter((segment) => segment.chapter === chapter.id).map((segment) => segment.narration),
  }));
}

export function transcriptMarkdown(video: Video, timed?: readonly TimedSegment[]): string {
  const sections = transcriptSections(video, timed);
  return [`# ${video.title} — transcript`, '', `Produced against the demo pact "${video.demoPact}". Synthetic data only.`, '', ...sections.flatMap((section) => [`## ${section.start ? `${section.start} ` : ''}${section.title}`, '', ...section.paragraphs.flatMap((paragraph) => [paragraph, ''])])].join('\n');
}
