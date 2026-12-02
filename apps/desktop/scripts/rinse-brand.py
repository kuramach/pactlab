#!/usr/bin/env python3
"""
Pactlab Rinse identity (T-211): writes the production SVGs in docs/brand/ — the mark, the app icon and
the two lockups. Wordmark letters are outlined from the real Manrope (the @fontsource/manrope .woff in
the pnpm store), so the SVGs need no font at render time.

  pip install fonttools && python3 apps/desktop/scripts/rinse-brand.py <manrope-files-dir>
  node apps/desktop/scripts/rinse-icons.mjs        # rasters: Tauri icon set, favicons, site assets
"""
import sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

NAVY = "#081127"
INDIGO = "#6978FF"
DEEP = "#2A3AA8"
OUT = Path(__file__).resolve().parents[3] / "docs" / "brand"


def ribbon(d: str, width: float = 1.7, casing: float = 1.5) -> str:
    """A peeled strip: a navy casing under an indigo core, so it reads as an outlined ribbon."""
    return (f'<path d="{d}" stroke="{NAVY}" stroke-width="{width + casing:.1f}"/>'
            f'<path d="{d}" stroke="{INDIGO}" stroke-width="{width}"/>')


def sheet(x0, y0, x1, y1, fill):
    return f'<path d="M{x0} {y0} L{x1} {y0 - 3} L{x1 + 1.5} {y1 - 3} L{x0 + 1.5} {y1} Z" fill="{fill}" stroke="{NAVY}" stroke-width="1.3" stroke-linejoin="round"/>'


def grater(dots_rows: int) -> str:
    """The grater plate (face with punched holes) and the document stack sliding down it, in plate-local
    coordinates: +x runs up the plate, -y is its face."""
    holes = "".join(
        f'<ellipse cx="{5 + col * 6.5 + (row % 2) * 3.2:.1f}" cy="{5 + row * 4:.1f}" rx="1.8" ry="1.15" fill="none" stroke="{NAVY}" stroke-width="1"/>'
        for row in range(dots_rows) for col in range(6 if row % 2 == 0 else 5)
    )
    sheets = "".join(sheet(22 + i * 0.8, -5 - i * 1.6, 56 + i * 0.8, -5 - i * 1.6 + 9, "#3F4FD8" if i else "#fff") for i in (4, 3, 2, 1, 0))
    return (f'<path d="M0 -3 H50 V12 H0 Z" fill="#fff" stroke="{NAVY}" stroke-width="1.8" stroke-linejoin="round"/>'
            f'{holes}{sheets}')


def mark_body(uid: str, compact: bool = False) -> str:
    g, c = f"{uid}g", f"{uid}c"
    flask_w = 7.5 if compact else 6.5
    strips = [
        "M62 4 C55 12 68 19 60.5 29 C55.5 36 64 41 59.5 50",
        "M57 52 C60 56 66 54 66 60",
        "M65 64 C59 66 56 72 60 78",
    ]
    liquid_strips = [
        "M41 88 C39 80 50 78 52 84 C53 88 49 90 47 88",
        "M62 96 C58 101 68 104 73 100 C77 97 75 92 71 93",
        "M70 80 C72 74 79 76 77 82",
    ]
    if compact:
        strips, liquid_strips = strips[:1], liquid_strips[:2]
    plate = "translate(55 -1) rotate(-33)"
    return (
        f'<defs><linearGradient id="{g}" gradientUnits="userSpaceOnUse" x1="30" y1="52" x2="90" y2="110">'
        f'<stop offset="0" stop-color="{DEEP}"/><stop offset="1" stop-color="{INDIGO}"/></linearGradient>'
        f'<clipPath id="{c}"><circle cx="60" cy="80" r="24.5"/></clipPath></defs>'
        f'<path d="M52 20 V54 C42 60 31 67 31 80 a29 29 0 1 0 58 0 C89 67 78 60 68 54 V20" fill="none" stroke="{NAVY}" stroke-width="{flask_w}"/>'
        f'<rect x="43" y="9" width="34" height="11" rx="5.5" fill="{NAVY}"/>'
        f'<g clip-path="url(#{c})"><path d="M33 77 Q46.5 68.5 60 76 T87 77 L87 108 L33 108 Z" fill="url(#{g})"/>'
        f'<g fill="none" stroke-linecap="round" stroke-linejoin="round">{"".join(ribbon(d, 1.6, 1.4) for d in liquid_strips)}</g></g>'
        f'<g transform="{plate}">{grater(2)}</g>'
        f'<g fill="none" stroke-linecap="round" stroke-linejoin="round">{"".join(ribbon(d) for d in strips)}'
        f'{"" if compact else ribbon("M84 13 C86 17 90 16 92 12", 1.5, 1.3)}</g>'
    )


def outline(font: TTFont, text: str, size: float, tracking: float = 0.0):
    """Outline `text` in `font`: returns (path data, advance width) with the baseline at y=0, y down."""
    cmap, glyphs, upm = font.getBestCmap(), font.getGlyphSet(), font["head"].unitsPerEm
    scale, x, parts = size / upm, 0.0, []
    for ch in text:
        name = cmap[ord(ch)]
        pen = SVGPathPen(glyphs)
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, x, 0)))
        parts.append(pen.getCommands())
        x += glyphs[name].width * scale + tracking
    return " ".join(parts), x - tracking


def svg(w, h, body, title):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img" aria-label="{title}">'
            f'<title>{title}</title>{body}</svg>\n')


def main(fonts: Path):
    bold, regular = TTFont(fonts / "manrope-latin-800-normal.woff"), TTFont(fonts / "manrope-latin-400-normal.woff")
    OUT.mkdir(parents=True, exist_ok=True)
    # Mark alone: the flask's 120 box plus the grater above it.
    mark = lambda uid: f'<g transform="translate(0 54)">{mark_body(uid)}</g>'
    (OUT / "rinse-mark.svg").write_text(svg(120, 174, mark("rm"), "Pactlab Rinse"))
    # App icon: the compact crop — grater tight over the flask.
    (OUT / "rinse-app-icon.svg").write_text(svg(120, 120, f'<g transform="translate(60 64) scale(0.74) translate(-68 -40)">{mark_body("ra", True)}</g>', "Pactlab Rinse"))
    # Horizontal lockup (primary): mark left, wordmark right, "rinse" beneath it in letter-spaced indigo.
    word, ww = outline(bold, "pactlab", 80)
    sub, sw = outline(regular, "rinse", 34, tracking=0)
    track = (ww - sw) / 4
    sub, sw = outline(regular, "rinse", 34, tracking=track)
    W, H = 128 + ww + 20, 174
    body = (f'{mark("rh")}<g transform="translate(134 108)" fill="{NAVY}"><path d="{word}"/></g>'
            f'<g transform="translate(134 156)" fill="{INDIGO}"><path d="{sub}"/></g>')
    (OUT / "rinse-lockup-horizontal.svg").write_text(svg(round(W), H, body, "Pactlab Rinse"))
    # Stacked lockup (secondary): mark above, "pactlab", then "Rinse".
    word2, w2 = outline(bold, "pactlab", 56)
    sub2, s2 = outline(regular, "Rinse", 26, tracking=6)
    W2 = round(w2 + 24)
    body2 = (f'<g transform="translate({(W2 - 120) / 2:.1f} 0)">{mark("rs")}</g>'
             f'<g transform="translate(12 234)" fill="{NAVY}"><path d="{word2}"/></g>'
             f'<g transform="translate({(W2 - s2) / 2:.1f} 268)" fill="{INDIGO}"><path d="{sub2}"/></g>')
    (OUT / "rinse-lockup-stacked.svg").write_text(svg(W2, 282, body2, "Pactlab Rinse"))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
