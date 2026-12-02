# Pactlab Rinse logo (T-211)

Chosen by Kumar on 2026-11-30: the Pactlab flask with a stack of documents sliding across a grater held over its mouth, peeled strips curling down into the gradient liquid. The concept renders (`rinse-logo-*.webp`) are references; the SVGs below are the production assets.

| File | Role |
|---|---|
| `rinse-lockup-horizontal.svg` | **Primary.** Mark left, "pactlab" (Manrope ExtraBold) right, "rinse" beneath in letter-spaced indigo. Site headers, the /rinse page, decks, email. |
| `rinse-lockup-stacked.svg` | **Secondary.** Mark above, "pactlab", then "Rinse". Square-ish slots only: installer splash, social avatars, print. |
| `rinse-mark.svg` | The mark alone, for places where the name is already on the page. |
| `rinse-app-icon.svg` | Compact crop (grater tight over the flask, fewer strips, heavier flask line) for 24–48 px and app icons. Below 64 px always use this, never the full mark. |

Colour: linework `#081127`, liquid and strips `#2A3AA8 → #6978FF`, "rinse" `#6978FF`. Transparent ground; the navy linework needs a light ground (use a white panel on navy bands). Letters are outlined from Manrope 800/400, so no font is needed to render.

- **Clear space:** half the flask's bulb diameter on every side (about the height of the "p" x-height in the horizontal lockup).
- **Minimum size:** horizontal lockup 120 px wide on screen (32 mm in print); stacked 64 px wide; full mark 40 px tall; app icon 16 px.
- Do not recolour, outline, rotate, animate, or redraw it. The animated launch flask in the Rinse app (T-178) is a separate, intentional exception.

Regenerate (the SVGs and every raster come from two scripts, so they cannot drift):

```bash
pip install fonttools
python3 apps/desktop/scripts/rinse-brand.py node_modules/.pnpm/@fontsource+manrope@5.3.0/node_modules/@fontsource/manrope/files
node apps/desktop/scripts/rinse-icons.mjs   # Tauri icons, site copies and favicons, legibility sheet
```

The Tauri icon set is committed in `apps/desktop/src-tauri/icons/`; the legibility pass is `docs/screenshots/T-211/app-icon-24-32-48.png`.
