// Training narration with ElevenLabs (T-090). Run through scripts/narrate.sh, which passes the API key on stdin.
// API (checked against elevenlabs.io/docs, 2026-11-29):
//   POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/with-timestamps?output_format=...  header xi-api-key
//     body { text, model_id, voice_settings, seed, previous_text, next_text }
//     200 { audio_base64, alignment: { characters, character_start_times_seconds, character_end_times_seconds }, normalized_alignment }
//   GET  https://api.elevenlabs.io/v2/voices?page_size=100[&next_page_token=...]  -> { voices, has_more, next_page_token }
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { staleNarration, videoProblems, type Narration, type Video, type VoiceSettings } from '../../training/pipeline/core.ts';

const API = 'https://api.elevenlabs.io';
const TRAINING = 'training';
const VOICE_FILE = join(TRAINING, 'style', 'voice.json');
const VOICE_ID = /^[A-Za-z0-9]{10,40}$/;

const readKey = async () => {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const key = Buffer.concat(chunks).toString('utf8').split('\n')[0]?.trim() ?? '';
  if (!key) throw new Error('No key on stdin. Run this through scripts/narrate.sh.');
  return key;
};

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const voice = () => readJson<VoiceSettings>(VOICE_FILE);
const loadVideo = (id: string) => {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`"${id}" is not a video id (a folder under training/).`);
  const video = readJson<Video>(join(TRAINING, id, 'video.json'));
  const problems = videoProblems(video);
  if (problems.length) throw new Error(`${id}/video.json has problems:\n- ${problems.join('\n- ')}`);
  return video;
};

async function call(key: string, path: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(`${API}${path}`, { ...init, headers: { 'xi-api-key': key, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  // The body of an error says why (quota, voice not found); it never echoes the key.
  if (!response.ok) throw new Error(`ElevenLabs ${response.status} on ${path.split('?')[0]}: ${(await response.text()).slice(0, 400)}`);
  return response.json();
}

interface Spoken {
  readonly audio_base64: string;
  readonly alignment: Narration['alignment'] | null;
}

async function speak(key: string, settings: VoiceSettings, text: string, context: { previous?: string; next?: string }) {
  const spoken = (await call(key, `/v1/text-to-speech/${settings.voiceId}/with-timestamps?output_format=${settings.outputFormat}`, {
    method: 'POST',
    body: JSON.stringify({
      text,
      model_id: settings.modelId,
      voice_settings: settings.settings,
      seed: settings.seed,
      // The neighbouring lines keep the intonation continuous across segments.
      ...(context.previous ? { previous_text: context.previous } : {}),
      ...(context.next ? { next_text: context.next } : {}),
    }),
  })) as Spoken;
  if (!spoken.alignment) throw new Error('ElevenLabs returned no timings; captions need them.');
  return { audio: Buffer.from(spoken.audio_base64, 'base64'), alignment: spoken.alignment };
}

const requireVoice = (settings: VoiceSettings) => {
  if (!VOICE_ID.test(settings.voiceId)) throw new Error('No series voice yet. Audition with --audition <voice_id>, then --choose <voice_id>.');
  return settings;
};

async function voices(key: string) {
  let token: string | undefined;
  do {
    const page = (await call(key, `/v2/voices?page_size=100${token ? `&next_page_token=${encodeURIComponent(token)}` : ''}`)) as {
      voices: { voice_id: string; name: string; category?: string; labels?: Record<string, string> }[];
      has_more: boolean;
      next_page_token?: string | null;
    };
    for (const entry of page.voices) console.log(`${entry.voice_id}  ${entry.name}  ${entry.category ?? ''}  ${Object.values(entry.labels ?? {}).join(', ')}`);
    token = page.has_more ? (page.next_page_token ?? undefined) : undefined;
  } while (token);
}

async function audition(key: string, voiceIds: string[]) {
  const pilot = loadVideo('core-1-run-your-first-pact');
  const first = pilot.segments[0];
  if (!first) throw new Error('The pilot has no segments.');
  const dir = join(TRAINING, 'style', 'auditions');
  mkdirSync(dir, { recursive: true });
  for (const voiceId of voiceIds) {
    if (!VOICE_ID.test(voiceId)) throw new Error(`"${voiceId}" is not a voice id (see --voices).`);
    const { audio } = await speak(key, { ...voice(), voiceId }, first.narration, {});
    writeFileSync(join(dir, `${voiceId}.mp3`), audio);
    console.log(`${dir}/${voiceId}.mp3`);
  }
  console.log('Listen, then: scripts/narrate.sh --choose <voice_id>');
}

function choose(voiceId: string | undefined) {
  if (!voiceId || !VOICE_ID.test(voiceId)) throw new Error('Give the voice id to use (see --voices).');
  writeFileSync(VOICE_FILE, `${JSON.stringify({ ...voice(), voiceId }, null, 2)}\n`);
  console.log(`The series voice is now ${voiceId} (${VOICE_FILE}). Commit it: every video uses this voice.`);
}

async function narrate(key: string, id: string, only: string[]) {
  const video = loadVideo(id);
  const settings = requireVoice(voice());
  const dir = join(TRAINING, id, 'narration');
  mkdirSync(dir, { recursive: true });
  const unknown = only.filter((segment) => !video.segments.some((entry) => entry.id === segment));
  if (unknown.length) throw new Error(`No such segment: ${unknown.join(', ')}`);
  let spoken = 0;
  for (const [index, segment] of video.segments.entries()) {
    if (only.length && !only.includes(segment.id)) continue;
    const file = join(dir, `${segment.id}.json`);
    let existing: Narration | null = null;
    try {
      existing = readJson<Narration>(file);
    } catch {
      existing = null;
    }
    const why = staleNarration(segment, existing, settings);
    if (!why && !only.length) continue;
    process.stdout.write(`${segment.id}: ${why ?? 'requested'} … `);
    const context: { previous?: string; next?: string } = {};
    const previous = video.segments[index - 1]?.narration;
    const next = video.segments[index + 1]?.narration;
    if (previous) context.previous = previous;
    if (next) context.next = next;
    const { audio, alignment } = await speak(key, settings, segment.narration, context);
    writeFileSync(join(dir, `${segment.id}.mp3`), audio);
    writeFileSync(file, `${JSON.stringify({ text: segment.narration, voice: settings, alignment } satisfies Narration)}\n`);
    spoken += segment.narration.length;
    console.log('done');
  }
  console.log(spoken ? `Narrated ${spoken} characters (about ${spoken} credits). Next: node scripts/training/capture.ts ${id}, then node scripts/training/render.ts ${id}` : 'Every segment is already narrated with the current script and voice.');
}

const [mode, ...rest] = process.argv.slice(2);
try {
  if (mode === '--choose') choose(rest[0]);
  else if (mode === '--voices') await voices(await readKey());
  else if (mode === '--audition') await audition(await readKey(), rest);
  else if (mode) await narrate(await readKey(), mode, rest);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
