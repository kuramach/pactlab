# Pactlab Academy — production doc (T-090)

This is how the training videos are made. A future producer, human or agent, should be able to reproduce the whole series from this directory alone.

**The pilot comes first.** Only Core 1, "Run your first pact", is produced until Kumar approves it and writes down the quality bar in `tasks/…/T-090.md`. The other videos stay `planned` in `series.json` until then, and `apps/site/lib/training.test.ts` enforces that.

## What a video is

- **Real product, real voice:** a real script, a consistent generated narrator, and **the actual product on screen**, captured from synthetic demo pacts.
- **Brand cards:** for ideas that are not a screen, such as the loop or the drag/neutral/cushion rule.
- **Accessibility:** captions, chapters and a transcript ship with every video. Enterprise buyers and LMS packaging expect them.
- **No generated footage:** it is not used for teaching. Generated clips are short, they garble UI text, and nobody learns a workflow from fake screens. The one allowed use is the series intro and outro sting (`style/sting-*.mp4`), and none is in use yet.

## Layout

```text
training/
  README.md                 this production doc
  series.json               the catalog: every video, its track, demo pact, status and (once published) media
  pipeline/core.ts          the pure pipeline: validation, timeline, captions, chapters, transcript (tested by the site)
  style/voice.json          the series voice: one voice id, model, format, seed and settings for every video
  <video>/video.json        the script and storyboard together: chapters, then segments of narration + shot
  <video>/qc.md             the QC checklist, signed off for this video
  <video>/narration/        ElevenLabs output per segment: <segment>.mp3 + <segment>.json (text, voice, timings)
  <video>/cards/            brand cards, 1920×1080 PNG
  <video>/captures/         app screens, 1920×1080 PNG, and manifest.json (app host, product version, date)
  <video>/build/            captions.vtt, chapters.vtt, transcript.md, timeline.json, poster.jpg, media.json
                            (video.mp4 too, but not in git: it is published to the site, recorded by size and sha256)
```

Everything except the MP4 is committed, including narration audio and captures. A re-render needs no new credits and no running app unless a screen or a line changed.

## The pipeline

Every step reads `video.json`. Edit the script there, and every later step picks the change up.

### 1. Script and storyboard (agent or producer)

Write `training/<video>/video.json`.

- **Chapters:** each has an id and a title, in order.
- **Segments:** each is one breath of narration and one shot.
  - A shot is a `card` (layout `title | statement | loop | steps | end`).
  - Or it is a `screen`: an app path with `{pact}` standing for the demo pact, plus optional `actions` (fill, check, click), a `focus` to scroll to, and `callouts` to outline. Each locator is a role, label or text, the same user-facing locators the e2e suite uses.
- **Review:** Kumar red-pens the narration in the PR before anything is narrated. That review costs nothing.
- **Checks:** `pnpm --filter ./apps/site test` validates every script. It refuses:
  - any pact not named `… (synthetic)`
  - a URL in place of an app path
  - a click that would change data (start, accept, submit, run, save, delete, …), because capture is read-only
  - placeholders
  - a length outside the video's minutes

### 2. Narration (Kumar runs this)

```bash
scripts/narrate.sh --set-key                     # once: the ElevenLabs API key, typed hidden, into the macOS keychain
scripts/narrate.sh --voices                      # the voices available to the account
scripts/narrate.sh --audition <id> <id> <id>     # pilot only: Core 1's first line in each, in style/auditions/
scripts/narrate.sh --choose <id>                 # pilot only: the series voice, written to style/voice.json (commit it)
scripts/narrate.sh core-1-run-your-first-pact    # narrate: only segments whose text or voice changed
```

- **The key:** it lives only in the login keychain, as service `ELEVENLABS_API_KEY`. It reaches `scripts/training/narrate.ts` on stdin, never on a command line, in the environment, in the repo or in an agent's session.
- **One request per segment:** each call goes to `POST /v1/text-to-speech/{voice_id}/with-timestamps`. The neighbouring lines are sent as `previous_text`/`next_text` so the intonation runs on across cuts. The character timings that come back drive the captions.
- **Stale audio:** if a segment's text or the voice settings change, its audio is out of date. `render.ts` refuses to use it until it is narrated again.

### 3. Visuals

```bash
TRAINING_APP_URL=https://app.stage.pactlab.ai \
TRAINING_DEMO_LINK=https://app.stage.pactlab.ai/demo/<token> \
TRAINING_PRODUCT_VERSION=<release tag> \
node scripts/training/capture.ts core-1-run-your-first-pact [segment …]
```

- **The demo org:** the link is a shared-demo buyer link (Admin console → Demos → Share a demo, ADR 0028). It signs in to a "Pactlab Demo n (synthetic)" organization. Only synthetic data is ever on screen. End the share when the capture is done.
  - Locally, `TRAINING_STORAGE_STATE` can point at a Playwright storage state signed in to a demo org instead.
- **Size:** screens are 1600×900 CSS pixels at 1.2× scale, which gives 1920×1080. The app's text stays legible at 1080p.
- **Callouts:** an indigo outline is drawn into the page around each callout target, so the callout is part of the capture. Help launchers, toasts and dev overlays are hidden.
- **Read-only:** the wizard shots fill fields and press Next. They never start a pact.
- **Cards:** drawn from one template in `capture.ts`: navy `#081127`, indigo `#6978ff`, Manrope, and the light logo. Install Manrope on the Mac first (fonts.google.com/specimen/Manrope). The capture refuses to draw a card in a fallback face.
- **Prerequisites:** Playwright and Chromium from the e2e suite: `pnpm install && pnpm --filter ./apps/e2e exec playwright install chromium`.

### 4. Assembly

```bash
brew install ffmpeg            # once
node scripts/training/render.ts core-1-run-your-first-pact
```

- **Checks first:** it refuses to start if any segment's narration is stale or missing, or any shot image is missing.
- **Per segment:** the still is held for lead (0.5 s), then narration, then tail (0.7 s), with a 0.25 s fade through navy at each cut. Video is H.264 at CRF 18, 30 fps, `-tune stillimage`.
- **Joining and loudness:** the clips are joined, then two-pass loudness normalization brings the audio to **-16 LUFS integrated and -1.5 dBTP**, the same for every video. Audio is AAC at 192 kbps, 48 kHz.
- **The MP4:** `build/video.mp4` gets MP4 chapter markers, an English soft-caption track and `+faststart`.
- **Text files and stills:** `build/captions.vtt` and `build/chapters.vtt` (WebVTT), `build/transcript.md`, `build/poster.jpg` (the first card) and `build/media.json` (duration, bytes, sha256).
- **Caption rules:**
  - Cues split at sentences, then fit to two lines of at most 42 characters.
  - No cue stays on screen longer than 7 s.
  - Each cue is timed to the spoken characters.
- **The transcript:** this is the script word for word, by chapter, with chapter start times.

### 5. QC, approval, publication

1. **Producer QC:** check every cut frame by frame and proofread the transcript against the script, using the checklist below. Tick it off in `training/<video>/qc.md`.
2. **Kumar's approval:** Kumar watches the MP4, ticks his line in `qc.md`, and the video's status in `series.json` becomes `approved` in a PR.
3. **Upload:** `scripts/training-publish.sh <video> v<n>` (Kumar, with his AWS sign-in) uploads the MP4, captions, chapters and poster to the site bucket, under `training/media/<video>/v<n>/`.
   - The script refuses a video that is not approved, a `qc.md` without Kumar's tick, and an existing version folder.
   - It prints the `media` block for `series.json`.
4. **Publish:** set the status to `published` and add the `media` block. The next site deploy shows the video on `/training`, with the transcript beneath it.

## Voice and style

- **ElevenLabs plan: Creator, $22 a month** (elevenlabs.io/pricing, read 2026-11-29; approved by Kumar on 2026-11-29 within $5–22).
  - **What it includes:** 121k credits a month, a commercial licence, and 192 kbps MP3 output through the API. Multilingual v2 costs 1 credit per character.
  - **Why not Starter:** Starter costs $6 for 30k credits, and its MP3 output stops at 128 kbps.
  - **Credits needed:** the pilot is about 5.1k characters. The whole series of 18 videos is about 110k, so it fits in one Creator month.
  - **After production:** upkeep is a few re-narrated segments a quarter, so the plan can drop to Starter. 192 kbps is then lost, so set `outputFormat` to `mp3_44100_128` and narrate the whole series again. Do not mix the two formats.
  - **Not needed:** Pro ($99) is only for 44.1 kHz PCM output, which this series does not need.
- **Model:** `eleven_multilingual_v2`. ElevenLabs recommends it for video narration ("most stable on long-form generations"), and it works on the text-to-speech timestamps endpoint. Its limit is 10,000 characters per request; segments are kept under 900.
- **Output format:** `mp3_44100_192`, which needs Creator or above.
- **Settings** (`style/voice.json`): stability 0.55, similarity_boost 0.75, style 0, use_speaker_boost true, speed 0.95, seed 90. Change them only for the whole series, then narrate every video again.
- **Voice:** one voice for every video, chosen in the pilot from auditions of Core 1's opening line. Its id goes in `style/voice.json` and is recorded here once chosen. **Chosen voice:** _not yet — Kumar picks it in the pilot._
- **Pace:** the scripts are written for about 150 words a minute, and the site test estimates each video's length from that.
- **Visual identity:** brand cards only, from the one template; app screens at 1920×1080 with indigo callouts; no other colours, fonts or transitions. A new card layout is a change to the template for the whole series, never a one-off.
- **Voice of the script:** the brand voice in `brand/BRAND.md`: direct, expert, zero hype. The narration teaches **what the build in front of the user does**. A line that describes an unbuilt feature fails QC.

## Templates

**Core videos** (6–10 min) teach the platform once, in order:

1. Run your first pact
2. Evidence and connectors
3. Findings and the claims register
4. The valuation bridge and scenarios
5. Phases and terms

Core 5 covers proposed terms as built. The redline register (T-089) is blocked, so it stays out of the script until it ships.

**Pack videos** (5–8 min) follow the same five chapters, in this order:

1. **The deal and what kills it:** the pack's lens in a minute.
2. **Its evidence:** what to connect or collect, and what good looks like.
3. **Signature findings:** the drags this pack exists to catch, on its demo pact.
4. **The worked pass:** the demo pact from evidence to bridge.
5. **Pitfalls:** the two or three mistakes users make in this industry.

The packs follow the site's order: fintech, healthcare, telecom & media, professional services, pharma & biotech, e-commerce & DTC, multifamily, commercial property, hotels, small clinics, hospitals.

**Venture Raise** is founder-facing ("Getting diligenced: run your raise"). It is the founder track's core asset for T-088.

A new pack gets a new pack video in this template, added to the quarterly review in T-088's ops cadence.

**Operator short** (Kumar's own use, never on the site): demo organizations, sharing a demo, and re-rendering a video.

## QC checklist

Tick each line in the video's `qc.md` after checking the rendered MP4, not the script.

- **Script**
  - Every line describes what the build on screen does today.
  - Kumar's red-pen notes are resolved.
- **Narration**
  - The series voice with unchanged settings.
  - Product terms are pronounced correctly.
  - No clipped word at a cut.
  - The level is even across the video.
- **Visuals**
  - Only synthetic demo pacts or brand cards: no customer, real person or real address.
  - Every callout outlines what the narration names.
  - No overlays, toasts, cursors or half-loaded screens.
  - Cards come from the template.
- **Captions, chapters, transcript**
  - Captions match the narration word for word and in time, two lines at most.
  - Chapters land on the right cuts.
  - The transcript is proofread against the script.
- **Sign-off**
  - Producer QC, with name and date.
  - Kumar's approval, recorded on the task.

## Re-render list

When a UI flow changes materially, find the videos that show it, for example `grep -l '"/deals/{pact}/valuation"' training/*/video.json`. Then:

1. Capture those segments again.
2. Re-render.
3. QC.
4. Publish as the next version folder.

If the narration still matches the screen, it is reused as it is.

| Video | Screens it shows | Rendered against | Status |
|---|---|---|---|
| core-1-run-your-first-pact | `/pacts/new` (wizard steps 1–2), `/deals/{pact}/sources`, `/deals/{pact}/evidence`, `/deals/{pact}/findings`, `/deals/{pact}/valuation` | not yet rendered | scripted, awaiting narration and capture |

Add a row when a video is scripted, and update "Rendered against" from `captures/manifest.json` on every render.

## Hosting

Videos are hosted on pactlab.ai only, never on YouTube (Kumar, 2026-11-29).

- **Where the files live:** in the site's private S3 bucket, served through CloudFront under `/training/media/*` (`infra/cdk/lib/site-stack.ts`).
  - That path serves files only, with byte ranges, no recompression and the site's security headers.
  - The site deploy's prune excludes it, so publishing the site never deletes a video.
  - The bucket is rebuilt from git if the stack is ever destroyed, but the videos are not. Re-publish them from their committed sources with `render.ts` and `training-publish.sh`.
- **Cost:** storage and bandwidth run to a few dollars a month at pilot scale.
- **The page:** `/training` lists the series.
  - **Before Kumar approves the pilot:** the page is noindex and stays out of the sitemap and `llms.txt`, though it can be reached by URL.
  - **Once Core 1 is `approved`:** it joins both automatically (`TRAINING_LISTED`).
- **The app's Academy:** the in-app Academy or help link to `/training` is a follow-up in `apps/web`, outside this task's scope.
