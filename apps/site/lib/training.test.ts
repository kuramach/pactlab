import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CAPTION_LINE,
  captionsVtt,
  chaptersVtt,
  cueRanges,
  estimatedMinutes,
  ffmetadata,
  pilotApproved,
  seriesProblems,
  staleNarration,
  timeline,
  transcriptMarkdown,
  videoProblems,
  vttTime,
  wrapCue,
  type Alignment,
  type Narration,
  type Video,
  type VoiceSettings,
} from '../../../training/pipeline/core';
import sitemap from '../app/sitemap';
import { llmsText, SITE_ROUTES, UNLISTED_ROUTES } from './seo';
import { mediaUrls, TRACKS, trackEntries, TRAINING_LISTED, TRAINING_SCRIPTS, TRAINING_SERIES } from './training';

const TRAINING = new URL('../../../training/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, TRAINING), 'utf8');
const readRepo = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const voice = JSON.parse(read('style/voice.json')) as VoiceSettings;

/** Timings as ElevenLabs returns them: one start and end per character of the text sent. */
function alignmentOf(text: string, secondsPerCharacter = 0.06): Alignment {
  const characters = [...text];
  return {
    characters,
    character_start_times_seconds: characters.map((_, index) => index * secondsPerCharacter),
    character_end_times_seconds: characters.map((_, index) => (index + 1) * secondsPerCharacter),
  };
}
const narrated = (text: string): Narration => ({ text, voice, alignment: alignmentOf(text) });

describe('the training series (T-090)', () => {
  it('is valid: the core path, eleven packs in site order, Venture Raise for founders, and the operator short', () => {
    expect(seriesProblems(TRAINING_SERIES)).toEqual([]);
    expect(trackEntries('core').map((entry) => entry.title)).toEqual([
      'Run your first pact',
      'Evidence and connectors',
      'Findings and the claims register',
      'The valuation bridge and scenarios',
      'Phases and terms',
    ]);
    expect(trackEntries('pack').map((entry) => entry.pack)).toEqual([
      'FINTECH', 'HEALTHCARE', 'TELECOM_MEDIA', 'PROFESSIONAL_SERVICES', 'PHARMA_BIOTECH', 'ECOMMERCE_DTC', 'MULTIFAMILY', 'COMMERCIAL_PROPERTY', 'HOTELS', 'SMALL_CLINICS', 'HOSPITALS',
    ]);
    expect(trackEntries('founder').map((entry) => entry.pack)).toEqual(['VENTURE_RAISE']);
    for (const entry of trackEntries('pack')) expect(entry.minutes).toEqual([5, 8]);
    expect(trackEntries('operator')).toHaveLength(1);
    // The operator short is for Pactlab's own use: never in the customer series on the site.
    expect(TRACKS.map((track) => track.track)).toEqual(['core', 'pack', 'founder']);
  });

  it('produces every video against a synthetic demo pact', () => {
    for (const entry of TRAINING_SERIES.entries) expect(entry.demoPact, entry.id).toMatch(/ \(synthetic\)$/);
  });

  it('holds everything past the pilot until Kumar approves the pilot', () => {
    const pilot = trackEntries('core')[0];
    expect(pilot?.id).toBe('core-1-run-your-first-pact');
    if (!pilotApproved(TRAINING_SERIES)) for (const entry of TRAINING_SERIES.entries.filter((other) => other !== pilot)) expect(entry.status, entry.id).toBe('planned');
  });

  it('commits a valid script for every video past planned, at the length its track allows', () => {
    const folders = readdirSync(TRAINING, { withFileTypes: true }).filter((entry) => entry.isDirectory() && existsSync(new URL(`${entry.name}/video.json`, TRAINING)));
    for (const entry of TRAINING_SERIES.entries.filter((other) => other.status !== 'planned')) {
      const video = JSON.parse(read(`${entry.id}/video.json`)) as Video;
      expect(video.id).toBe(entry.id);
      expect(video.demoPact).toBe(entry.demoPact);
      expect(videoProblems(video), entry.id).toEqual([]);
      expect(TRAINING_SCRIPTS[entry.id], `${entry.id} is not in TRAINING_SCRIPTS`).toEqual(video);
      const minutes = estimatedMinutes(video);
      expect(minutes, entry.id).toBeGreaterThanOrEqual(entry.minutes[0]);
      expect(minutes, entry.id).toBeLessThanOrEqual(entry.minutes[1]);
      expect(existsSync(new URL(`${entry.id}/qc.md`, TRAINING)), `${entry.id}/qc.md`).toBe(true);
    }
    for (const folder of folders) expect(TRAINING_SERIES.entries.map((entry) => entry.id)).toContain(folder.name);
  });

  it('keeps the pilot to the whole loop in one pass, in the order the brief sets', () => {
    const pilot = TRAINING_SCRIPTS['core-1-run-your-first-pact'];
    expect(pilot?.chapters.map((chapter) => chapter.title)).toEqual(['What a pact is', 'Start a Pact', 'Connect evidence', 'Read findings', 'See the bridge', "What's next"]);
    const paths = pilot?.segments.flatMap((segment) => (segment.shot.kind === 'screen' ? [segment.shot.path] : [])) ?? [];
    expect(paths).toEqual(expect.arrayContaining(['/pacts/new', '/deals/{pact}/sources', '/deals/{pact}/evidence', '/deals/{pact}/findings', '/deals/{pact}/valuation']));
  });

  it('serves published media only from its versioned folder on pactlab.ai', () => {
    for (const entry of TRAINING_SERIES.entries) {
      const urls = mediaUrls(entry);
      if (entry.status !== 'published') expect(urls, entry.id).toBeNull();
      else for (const url of Object.values(urls ?? {})) expect(url).toMatch(new RegExp(`^/training/media/${entry.id}/v\\d+/`));
    }
  });
});

describe('the /training page before and after the pilot (T-090)', () => {
  it('exists as a page, but is out of the sitemap and llms.txt until the pilot is approved', () => {
    expect(SITE_ROUTES).toContain('/training');
    const urls = sitemap().map((entry) => entry.url);
    if (TRAINING_LISTED) {
      expect(UNLISTED_ROUTES).not.toContain('/training');
      expect(urls).toContain('https://pactlab.ai/training/');
      expect(llmsText()).toContain('https://pactlab.ai/training/');
    } else {
      expect(UNLISTED_ROUTES).toContain('/training');
      expect(urls).not.toContain('https://pactlab.ai/training/');
      expect(llmsText()).not.toContain('/training');
    }
  });

  it('marks the page noindex while unlisted', () => {
    const page = readFileSync(new URL('../app/(en)/training/page.tsx', import.meta.url), 'utf8');
    expect(page).toContain('TRAINING_LISTED ? {} : { robots: { index: false, follow: false } }');
  });
});

describe('script guardrails (T-090)', () => {
  const base: Video = {
    id: 'sample',
    title: 'Sample',
    demoPact: 'Fintech demo (synthetic)',
    chapters: [{ id: 'one', title: 'One' }],
    segments: [{ id: 'a', chapter: 'one', narration: 'Hello.', shot: { kind: 'screen', path: '/deals/{pact}/findings', pact: 'Fintech demo (synthetic)' } }],
  };
  const withShot = (shot: Video['segments'][number]['shot']): Video => ({ ...base, segments: [{ id: 'a', chapter: 'one', narration: 'Hello.', shot }] });

  it('accepts a read-only shot of a synthetic demo pact', () => {
    expect(videoProblems(base)).toEqual([]);
  });

  it('refuses a pact that is not a synthetic demo pact', () => {
    expect(videoProblems({ ...base, demoPact: 'Acme Corp acquisition' })).toEqual([expect.stringContaining('not a synthetic demo pact')]);
    expect(videoProblems(withShot({ kind: 'screen', path: '/deals/{pact}', pact: 'Acme Corp' }))).toEqual([expect.stringContaining('not a synthetic demo pact')]);
  });

  it('refuses a click that would change data, and a full URL in place of an app path', () => {
    for (const name of ['Start Pact', 'Accept', 'Submit for approval', 'Run Fintech checks', 'Delete deal']) {
      expect(videoProblems(withShot({ kind: 'screen', path: '/pacts/new', actions: [{ click: { role: 'button', name } }] })), name).toEqual([expect.stringContaining('read-only')]);
    }
    expect(videoProblems(withShot({ kind: 'screen', path: '/pacts/new', actions: [{ click: { role: 'button', name: 'Next' } }] }))).toEqual([]);
    for (const path of ['https://customer.example/deals', '//evil.example/x', 'deals']) expect(videoProblems(withShot({ kind: 'screen', path })), path).toEqual([expect.stringContaining('app path')]);
  });

  it('refuses placeholders, untrimmed narration, unknown and out-of-order chapters', () => {
    const video: Video = {
      ...base,
      chapters: [{ id: 'one', title: 'One' }, { id: 'two', title: 'Two' }],
      segments: [
        { id: 'a', chapter: 'two', narration: 'TODO write this.', shot: { kind: 'card', card: { layout: 'title', heading: 'A' } } },
        { id: 'b', chapter: 'one', narration: ' Spaced. ', shot: { kind: 'card', card: { layout: 'title', heading: 'B' } } },
        { id: 'c', chapter: 'three', narration: 'Fine.', shot: { kind: 'card', card: { layout: 'title', heading: 'C' } } },
      ],
    };
    expect(videoProblems(video)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('placeholder'),
        expect.stringContaining('out of order'),
        expect.stringContaining('leading or trailing space'),
        expect.stringContaining('unknown chapter'),
      ]),
    );
  });
});

describe('captions, chapters and transcript from the narration timings (T-090)', () => {
  const video: Video = {
    id: 'sample',
    title: 'Sample',
    demoPact: 'Fintech demo (synthetic)',
    chapters: [{ id: 'intro', title: 'Intro' }, { id: 'loop', title: 'The loop' }],
    segments: [
      { id: 'a', chapter: 'intro', narration: 'Run your first pact. It takes one pass.', shot: { kind: 'card', card: { layout: 'title', heading: 'A' } } },
      {
        id: 'b',
        chapter: 'loop',
        narration: 'Evidence comes in from the target systems and documents, and Pactlab normalizes it into records you can trace back to their source, every single one of them.',
        shot: { kind: 'card', card: { layout: 'loop', heading: 'B' } },
      },
    ],
  };
  const narrations = Object.fromEntries(video.segments.map((segment) => [segment.id, narrated(segment.narration)]));
  const seconds = { a: 3, b: 10 };

  it('lays segments back to back with the lead and tail silences', () => {
    expect(timeline(video, seconds)).toEqual([
      { id: 'a', chapter: 'intro', start: 0, end: 4.2, audioStart: 0.5 },
      { id: 'b', chapter: 'loop', start: 4.2, end: 15.4, audioStart: 4.7 },
    ]);
    expect(() => timeline(video, { a: 3 })).toThrow('segment b');
  });

  it('splits captions at sentences, then into two lines of at most 42 characters', () => {
    const text = video.segments[1]?.narration ?? '';
    const ranges = cueRanges(text);
    expect(ranges.length).toBeGreaterThan(1);
    expect(ranges.map(([from, to]) => text.slice(from, to)).join(' ')).toBe(text);
    for (const [from, to] of ranges) for (const line of wrapCue(text.slice(from, to)).split('\n')) expect(line.length).toBeLessThanOrEqual(CAPTION_LINE);
    expect(cueRanges('One. Two!').map(([from, to]) => 'One. Two!'.slice(from, to))).toEqual(['One.', 'Two!']);
  });

  it('writes WebVTT captions timed to the spoken words, never over seven seconds a cue', () => {
    const vtt = captionsVtt(video, timeline(video, seconds), narrations);
    expect(vtt.startsWith('WEBVTT\n')).toBe(true);
    expect(vtt).toContain('00:00:00.500 --> 00:00:01.700\nRun your first pact.');
    const cues = [...vtt.matchAll(/(\d\d):(\d\d):(\d\d)\.(\d{3}) --> (\d\d):(\d\d):(\d\d)\.(\d{3})/g)].map((match) => {
      const at = (offset: number) => Number(match[offset]) * 3600 + Number(match[offset + 1]) * 60 + Number(match[offset + 2]) + Number(match[offset + 3]) / 1000;
      return [at(1), at(5)] as const;
    });
    for (const [start, end] of cues) {
      expect(end).toBeGreaterThan(start);
      expect(end - start).toBeLessThanOrEqual(7.01);
    }
    for (let index = 1; index < cues.length; index++) expect(cues[index]?.[0]).toBeGreaterThanOrEqual(cues[index - 1]?.[1] ?? 0);
  });

  it('writes chapters as WebVTT and as MP4 chapter metadata', () => {
    const timed = timeline(video, seconds);
    expect(chaptersVtt(video, timed)).toContain('intro\n00:00:00.000 --> 00:00:04.200\nIntro');
    expect(chaptersVtt(video, timed)).toContain('loop\n00:00:04.200 --> 00:00:15.400\nThe loop');
    const meta = ffmetadata(video, timed);
    expect(meta.startsWith(';FFMETADATA1\n')).toBe(true);
    expect(meta).toContain('[CHAPTER]\nTIMEBASE=1/1000\nSTART=4200\nEND=15400\ntitle=The loop');
  });

  it('writes the transcript as the script, word for word, by chapter', () => {
    const transcript = transcriptMarkdown(video, timeline(video, seconds));
    expect(transcript).toContain('## 0:04 The loop');
    for (const segment of video.segments) expect(transcript).toContain(segment.narration);
    expect(transcript).toContain('Synthetic data only.');
  });

  it('formats WebVTT times past the hour', () => {
    expect(vttTime(3723.0456)).toBe('01:02:03.046');
  });

  it('refuses narration that no longer matches the script or the series voice', () => {
    const segment = video.segments[0];
    if (!segment) throw new Error('no segment');
    expect(staleNarration(segment, null, voice)).toBe('not narrated');
    expect(staleNarration(segment, narrated(segment.narration), voice)).toBeNull();
    expect(staleNarration(segment, narrated('An older line.'), voice)).toContain('script changed');
    expect(staleNarration(segment, { ...narrated(segment.narration), voice: { ...voice, settings: { ...voice.settings, speed: 1.1 } } }, voice)).toContain('voice settings');
  });
});

describe('narration and publication scripts (T-090)', () => {
  it('uses one ElevenLabs model and voice settings for the whole series, documented in the production doc', () => {
    expect(voice.modelId).toBe('eleven_multilingual_v2');
    expect(voice.outputFormat).toBe('mp3_44100_192');
    const readme = read('README.md');
    expect(readme).toContain(voice.modelId);
    expect(readme).toContain(voice.outputFormat);
    expect(readme).toContain('Creator');
    for (const heading of ['## The pipeline', '## QC checklist', '## Voice and style', '## Re-render list']) expect(readme).toContain(heading);
  });

  it('keeps the ElevenLabs key in the keychain: typed hidden, passed on stdin, never on a command line', () => {
    const narrate = readRepo('scripts/narrate.sh');
    expect(narrate).toMatch(/security add-generic-password .* -U -w\n/);
    expect(narrate).toContain('-s "$SERVICE" -w | node');
    expect(narrate).toContain('SERVICE=ELEVENLABS_API_KEY');
    expect(narrate).not.toMatch(/export ELEVENLABS_API_KEY|ELEVENLABS_API_KEY=\S/);
  });

  it('publishes only an approved, signed-off video, into a new version folder', () => {
    const publish = readRepo('scripts/training-publish.sh');
    expect(publish).toContain('approved | published');
    expect(publish).toContain("grep -q '^- \\[x\\] Kumar'");
    expect(publish).toContain('already exists; a re-render gets a new version folder');
    expect(publish).toContain('training/media/$VIDEO/$VERSION');
  });

  it('keeps rendered MP4s out of git: they live on the site, recorded by size and hash', () => {
    expect(read('.gitignore')).toContain('*/build/video.mp4');
  });
});
