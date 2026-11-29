// Training assembly (T-090): narration + shots -> 1080p MP4 with chapters and captions, plus the
// WebVTT captions and chapters, the transcript and a poster, all under training/<video>/build/.
//   node scripts/training/render.ts <video>
// Needs ffmpeg and ffprobe (brew install ffmpeg). Refuses to render from stale narration or missing shots.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { captionsVtt, chaptersVtt, ffmetadata, staleNarration, timeline, transcriptMarkdown, videoProblems, type Narration, type Video, type VoiceSettings } from '../../training/pipeline/core.ts';

const ROOT = new URL('../..', import.meta.url).pathname;
const FPS = 30;
const FADE = 0.25;
/** Web narration loudness: -16 LUFS integrated, -1.5 dBTP, the same for every video. */
const LOUDNESS = { I: -16, TP: -1.5, LRA: 11 };
const NAVY = '0x081127';

const id = process.argv[2];
if (!id || !/^[a-z0-9-]+$/.test(id)) fail('usage: node scripts/training/render.ts <video>');
for (const tool of ['ffmpeg', 'ffprobe']) if (spawnSync(tool, ['-version']).status !== 0) fail(`${tool} is not installed: brew install ffmpeg`);

const dir = join(ROOT, 'training', id);
const video = JSON.parse(readFileSync(join(dir, 'video.json'), 'utf8')) as Video;
const voice = JSON.parse(readFileSync(join(ROOT, 'training', 'style', 'voice.json'), 'utf8')) as VoiceSettings;
const problems = videoProblems(video);
if (problems.length) fail(`${id}/video.json has problems:\n- ${problems.join('\n- ')}`);

const narrations: Record<string, Narration> = {};
const audioSeconds: Record<string, number> = {};
const missing: string[] = [];
for (const segment of video.segments) {
  const json = join(dir, 'narration', `${segment.id}.json`);
  const narration = existsSync(json) ? (JSON.parse(readFileSync(json, 'utf8')) as Narration) : null;
  const why = staleNarration(segment, narration, voice);
  if (why || !narration) missing.push(`${segment.id}: ${why ?? 'not narrated'} (scripts/narrate.sh ${id})`);
  else narrations[segment.id] = narration;
  const shot = shotFile(segment.id, segment.shot.kind);
  if (!existsSync(shot)) missing.push(`${segment.id}: no ${segment.shot.kind} image (node scripts/training/capture.ts ${id})`);
}
if (missing.length) fail(`Not ready to render:\n- ${missing.join('\n- ')}`);
for (const segment of video.segments) audioSeconds[segment.id] = probeSeconds(join(dir, 'narration', `${segment.id}.mp3`));

const build = join(dir, 'build');
const work = join(build, 'work');
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const timed = timeline(video, audioSeconds);
writeFileSync(join(build, 'captions.vtt'), captionsVtt(video, timed, narrations));
writeFileSync(join(build, 'chapters.vtt'), chaptersVtt(video, timed));
writeFileSync(join(build, 'transcript.md'), transcriptMarkdown(video, timed));
writeFileSync(join(work, 'ffmetadata.txt'), ffmetadata(video, timed));
writeFileSync(join(build, 'timeline.json'), `${JSON.stringify(timed, null, 2)}\n`);

// One clip per segment: the still held for its narration, a short fade through navy at each cut.
const list: string[] = [];
for (const segment of timed) {
  const duration = (segment.end - segment.start).toFixed(3);
  const delayMs = Math.round((segment.audioStart - segment.start) * 1000);
  const clip = join(work, `${segment.id}.mkv`);
  ffmpeg([
    '-loop', '1', '-framerate', String(FPS), '-t', duration, '-i', shotFile(segment.id, video.segments.find((entry) => entry.id === segment.id)?.shot.kind ?? 'card'),
    '-i', join(dir, 'narration', `${segment.id}.mp3`),
    '-filter_complex',
    `[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=${NAVY},format=yuv420p,` +
      `fade=t=in:st=0:d=${FADE}:color=${NAVY},fade=t=out:st=${(Number(duration) - FADE).toFixed(3)}:d=${FADE}:color=${NAVY}[v];` +
      `[1:a]aresample=48000,aformat=channel_layouts=mono,adelay=${delayMs}:all=1,apad,atrim=0:${duration}[a]`,
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-tune', 'stillimage', '-r', String(FPS), '-c:a', 'pcm_s16le', clip,
  ]);
  list.push(`file '${clip.replace(/'/g, "'\\''")}'`);
}
writeFileSync(join(work, 'list.txt'), `${list.join('\n')}\n`);
const joined = join(work, 'joined.mkv');
ffmpeg(['-f', 'concat', '-safe', '0', '-i', join(work, 'list.txt'), '-c', 'copy', joined]);

// Two-pass loudness normalization, so every video in the series plays at the same level.
const measure = spawnSync('ffmpeg', ['-hide_banner', '-i', joined, '-af', `loudnorm=I=${LOUDNESS.I}:TP=${LOUDNESS.TP}:LRA=${LOUDNESS.LRA}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' });
const measured = JSON.parse(measure.stderr.slice(measure.stderr.lastIndexOf('{'))) as Record<string, string>;
const loudnorm =
  `loudnorm=I=${LOUDNESS.I}:TP=${LOUDNESS.TP}:LRA=${LOUDNESS.LRA}:measured_I=${measured['input_i']}:measured_TP=${measured['input_tp']}:` +
  `measured_LRA=${measured['input_lra']}:measured_thresh=${measured['input_thresh']}:offset=${measured['target_offset']}:linear=true,aresample=48000`;

const mp4 = join(build, 'video.mp4');
ffmpeg([
  '-i', joined, '-i', join(work, 'ffmetadata.txt'), '-i', join(build, 'captions.vtt'),
  '-map', '0:v', '-map', '0:a', '-map', '2:s', '-map_metadata', '1', '-map_chapters', '1',
  '-c:v', 'copy', '-af', loudnorm, '-c:a', 'aac', '-b:a', '192k', '-c:s', 'mov_text', '-metadata:s:s:0', 'language=eng', '-metadata:s:a:0', 'language=eng',
  '-movflags', '+faststart', mp4,
]);
const first = video.segments[0];
if (first) ffmpeg(['-i', shotFile(first.id, first.shot.kind), '-vf', 'scale=1920:1080', '-q:v', '3', join(build, 'poster.jpg')]);
rmSync(work, { recursive: true, force: true });

const bytes = statSync(mp4).size;
const media = { durationSeconds: Math.round(probeSeconds(mp4)), mp4Bytes: bytes, mp4Sha256: createHash('sha256').update(readFileSync(mp4)).digest('hex') };
writeFileSync(join(build, 'media.json'), `${JSON.stringify(media, null, 2)}\n`);
console.log(`Rendered ${mp4}: ${Math.floor(media.durationSeconds / 60)}:${String(media.durationSeconds % 60).padStart(2, '0')}, ${(bytes / 1e6).toFixed(1)} MB.`);
console.log(`Next: QC every cut against training/${id}/qc.md, then Kumar's review.`);

function shotFile(segmentId: string, kind: 'card' | 'screen') {
  return join(dir, kind === 'card' ? 'cards' : 'captures', `${segmentId}.png`);
}

function probeSeconds(file: string): number {
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file], { encoding: 'utf8' }).trim());
  if (!(seconds > 0)) fail(`could not read the length of ${file}`);
  return seconds;
}

function ffmpeg(args: string[]) {
  const run = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  if (run.status !== 0) fail(`ffmpeg failed: ${run.stderr.slice(-1200)}`);
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
