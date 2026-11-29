#!/usr/bin/env bash
# Narrate a training video with ElevenLabs (T-090, training/README.md). Kumar runs this; agents never do.
#   scripts/narrate.sh --set-key                       # the ElevenLabs API key, typed hidden, into your macOS keychain (once)
#   scripts/narrate.sh --voices                        # the voices on the account, to pick the series voice
#   scripts/narrate.sh --audition <voice_id> [...]     # the pilot's first segment in each voice, into training/style/auditions/
#   scripts/narrate.sh --choose <voice_id>             # make it the series voice (training/style/voice.json)
#   scripts/narrate.sh <video> [segment ...]           # narrate a video: only segments whose script or voice changed
# The key lives in the keychain only. It reaches the helper on stdin, never on a command line or in the environment.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SERVICE=ELEVENLABS_API_KEY
MODE="${1:?usage: scripts/narrate.sh --set-key | --voices | --audition <voice_id>... | --choose <voice_id> | <video> [segment ...]}"

[ "$(uname)" = Darwin ] || { echo "This uses the macOS keychain; run it on your Mac." >&2; exit 1; }
command -v node >/dev/null || { echo "Node is needed (the repo's version: see package.json engines)." >&2; exit 1; }

if [ "$MODE" = --set-key ]; then
  echo "Paste the ElevenLabs API key (elevenlabs.io: Developers -> API keys) at the prompt; it is hidden."
  # -w last makes security prompt for the value itself, so it is never on a command line. -U replaces an old key.
  security add-generic-password -a "$USER" -s "$SERVICE" -l "Pactlab ElevenLabs API key (training narration)" -U -w
  echo "Saved in your login keychain as '$SERVICE'."
  exit 0
fi

cd "$ROOT"
if [ "$MODE" = --choose ]; then
  node --no-warnings scripts/training/narrate.ts "$@" </dev/null
  exit 0
fi

KEY_CHECK=$(security find-generic-password -a "$USER" -s "$SERVICE" >/dev/null 2>&1 && echo yes || echo no)
[ "$KEY_CHECK" = yes ] || { echo "No ElevenLabs key yet. Run: scripts/narrate.sh --set-key" >&2; exit 1; }

# The key goes to the helper on stdin; its first line is the key, nothing else is read from stdin.
security find-generic-password -a "$USER" -s "$SERVICE" -w | node --no-warnings scripts/training/narrate.ts "$@"
