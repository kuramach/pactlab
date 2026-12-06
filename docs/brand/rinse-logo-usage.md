# Pactlab Rinse logo (T-211)

Chosen by Kumar on 2026-11-30: the grater-flask mark with the **horizontal lockup**. The `.webp` renders in this
folder are the concept references; the SVGs are the production assets.

| File | Use |
|---|---|
| `rinse-logo-horizontal.svg` / `-dark.svg` | **Primary lockup.** Mark left, "pactlab" (Manrope ExtraBold), "rinse" beneath in letter-spaced indigo. Headers, the /rinse hero, release notes, decks. |
| `rinse-logo-stacked.svg` / `-dark.svg` | **Secondary lockup.** Mark above, "pactlab", then "Rinse". Square-ish spaces: social cards, installer splash, slides. |
| `rinse-mark.svg` / `-dark.svg` | The full mark alone, where the lockup would repeat the name. |
| `rinse-mark-compact.svg` | Grater tight over the flask, heavier strokes, fewer holes: the favicon and any use under 64 px. |
| `rinse-app-icon.svg` | The compact mark on a white rounded tile: the desktop app icon source. |

The `-dark` files are for navy or dark surfaces (white linework and wordmark). Words are outlined from the real
Manrope files (ExtraBold for "pactlab", Regular for "rinse"), so no file needs the font installed. Colours: navy
`#081127`, liquid and strips `#2A3AA8 → #6978FF`, "rinse" `#6978FF`. The flask is the locked Pactlab flask shape.

- **Clear space:** at least the width of the flask's rim (the cap at the neck, about 1/3 of the flask's width) on every side.
- **Minimum size:** full mark 48 px tall, compact mark 16 px, horizontal lockup 32 px tall, stacked lockup 64 px tall. Below 48 px use the compact mark alone.
- Do not recolour, outline, rotate, animate (the animated launch flask is separate, T-178) or restyle the wordmark.

## Rebuilding

```bash
python3 docs/brand/build-rinse-logo.py                          # the SVGs here (needs fontTools)
pnpm --filter @pactlab/site exec node scripts/build-rinse-icons.mjs   # Tauri icon set, /rinse favicons, legibility sheet
```

`apps/desktop/src-tauri/icons/` is committed (the Tauri bundle reads it); `docs/screenshots/T-211/` holds the 24/32/48 px legibility sheet.
