#!/usr/bin/env python3
"""Builds the Rinse identity SVGs in docs/brand/ (T-211).

Run from the repository root (needs fontTools; Manrope comes from the installed @fontsource/manrope):

    python3 docs/brand/build-rinse-logo.py

Writes rinse-mark.svg, rinse-mark-dark.svg, rinse-app-icon.svg, rinse-logo-horizontal.svg,
rinse-logo-horizontal-dark.svg, rinse-logo-stacked.svg, rinse-logo-stacked-dark.svg. Words are outlined
from the real Manrope files (ExtraBold for "pactlab", Regular for "rinse"), so no SVG needs the font.
"""
import glob
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = Path(__file__).parent
NAVY, INDIGO, DEEP = "#081127", "#6978FF", "#2A3AA8"


def font(weight: int) -> TTFont:
    found = sorted(glob.glob(str(HERE / f"../../node_modules/.pnpm/@fontsource+manrope@*/node_modules/@fontsource/manrope/files/manrope-latin-{weight}-normal.woff")))
    if not found:
        raise SystemExit("Run pnpm install first: @fontsource/manrope is missing")
    return TTFont(found[0])


def outline(face: TTFont, text: str, size: float, tracking: float = 0.0, fit_width: float | None = None):
    """Glyph outlines as one path 'd' string at (0,0) on the baseline; returns (d, width). tracking is in em."""
    units = face["head"].unitsPerEm
    glyphs, cmap, hmtx = face.getGlyphSet(), face.getBestCmap(), face["hmtx"]
    scale = size / units
    advances = [hmtx[cmap[ord(c)]][0] * scale for c in text]
    if fit_width is not None:  # letter-space so the word spans fit_width exactly (last glyph's own width counts)
        last = face["glyf"][cmap[ord(text[-1])]]
        ink_last = (last.xMax if hasattr(last, "xMax") else advances[-1]) * scale
        first = face["glyf"][cmap[ord(text[0])]]
        lsb = first.xMin * scale
        gap = (fit_width - sum(advances[:-1]) - ink_last + lsb) / (len(text) - 1)
    else:
        gap = tracking * size
    x, parts = 0.0, []
    for char, advance in zip(text, advances):
        pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
        glyphs[cmap[ord(char)]].draw(TransformPen(pen, (scale, 0, 0, -scale, x, 0)))
        parts.append(pen.getCommands())
        x += advance + gap
    return " ".join(parts), x - gap


def mark_body(compact: bool = False, dark: bool = False) -> str:
    """The grater-flask mark in flask coordinates (the locked flask family: 120-unit grid, bulb centre 60,80)."""
    ink = "#FFFFFF" if dark else NAVY
    paper = NAVY if dark else "#FFFFFF"
    w = 7.5 if compact else 6.5
    if compact:
        holes = [(-22, -3), (-10, -3), (2, -3), (-16, 4), (-4, 4), (8, 4)]
        hole_w = 2.6
        # grater held tight over the mouth, strips short and bold
        tilt = "translate(70 -3) rotate(-28) scale(1.05)"
        strips = f"""
  <path d="M55 9 C53 18 63 20 60 31" fill="none" stroke="{ink}" stroke-width="6.4" stroke-linecap="round"/>
  <path d="M55 9 C53 18 63 20 60 31" fill="none" stroke="{INDIGO}" stroke-width="3.2" stroke-linecap="round"/>
  <path d="M64 12 C66 20 59 24 62 36" fill="none" stroke="{ink}" stroke-width="6.4" stroke-linecap="round"/>
  <path d="M64 12 C66 20 59 24 62 36" fill="none" stroke="{INDIGO}" stroke-width="3.2" stroke-linecap="round"/>"""
        liquid_curls = f"""
  <g clip-path="url(#rm-bulb)"><path d="M48 90 C50 82 58 82 58 90 S66 98 70 88" fill="none" stroke="{ink}" stroke-width="5" stroke-linecap="round"/>
  <path d="M48 90 C50 82 58 82 58 90 S66 98 70 88" fill="none" stroke="{INDIGO}" stroke-width="2.4" stroke-linecap="round"/></g>"""
    else:
        holes = [(-24, -3.5), (-14, -3.5), (-4, -3.5), (6, -3.5), (-19, 3.5), (-9, 3.5), (1, 3.5), (11, 3.5)]
        hole_w = 1.7
        tilt = "translate(74 -14) rotate(-30)"
        strips = f"""
  <path d="M51 5 C49 14 61 16 58 27 S63 40 60 49" fill="none" stroke="{ink}" stroke-width="4.2" stroke-linecap="round"/>
  <path d="M51 5 C49 14 61 16 58 27 S63 40 60 49" fill="none" stroke="{INDIGO}" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M58 7 C57 12 52 13 54 18" fill="none" stroke="{ink}" stroke-width="3.6" stroke-linecap="round"/>
  <path d="M58 7 C57 12 52 13 54 18" fill="none" stroke="{INDIGO}" stroke-width="1.8" stroke-linecap="round"/>
  <path d="M63 40 C67 42 66 48 62 49" fill="none" stroke="{ink}" stroke-width="3.2" stroke-linecap="round"/>
  <path d="M63 40 C67 42 66 48 62 49" fill="none" stroke="{INDIGO}" stroke-width="1.5" stroke-linecap="round"/>
  <path d="M65 56 C68 58 66 64 61 64" fill="none" stroke="{ink}" stroke-width="3.2" stroke-linecap="round"/>
  <path d="M65 56 C68 58 66 64 61 64" fill="none" stroke="{INDIGO}" stroke-width="1.5" stroke-linecap="round"/>
  <path d="M86 -3 C89 -4 91 -2 90 1" fill="none" stroke="{ink}" stroke-width="3" stroke-linecap="round"/>
  <path d="M86 -3 C89 -4 91 -2 90 1" fill="none" stroke="{INDIGO}" stroke-width="1.4" stroke-linecap="round"/>"""
        liquid_curls = f"""
  <g clip-path="url(#rm-bulb)">
  <path d="M45 92 C46 84 55 84 55 91 S62 98 66 90" fill="none" stroke="{ink}" stroke-width="3.8" stroke-linecap="round"/>
  <path d="M45 92 C46 84 55 84 55 91 S62 98 66 90" fill="none" stroke="#8D98FF" stroke-width="1.8" stroke-linecap="round"/>
  <path d="M60 99 C66 102 74 98 74 91" fill="none" stroke="{ink}" stroke-width="3.8" stroke-linecap="round"/>
  <path d="M60 99 C66 102 74 98 74 91" fill="none" stroke="#8D98FF" stroke-width="1.8" stroke-linecap="round"/></g>"""
    hole_marks = "".join(f'<ellipse cx="{x}" cy="{y}" rx="{hole_w * 1.2}" ry="{hole_w}" fill="{ink}"/>' for x, y in holes)
    sheets = "".join(
        f'<path d="M{2 + i * 0.6} {-17 + i * 2.2} H{40 + i * 0.6} V{3 + i * 2.2} H{2 + i * 0.6} Z" fill="url(#rm-grad)" stroke="{ink}" stroke-width="1.5" stroke-linejoin="round"/>'
        for i in range(4, 0, -1)
    )
    return f"""
  <defs>
    <linearGradient id="rm-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{DEEP}"/><stop offset="1" stop-color="{INDIGO}"/></linearGradient>
    <clipPath id="rm-bulb"><circle cx="60" cy="80" r="24.5"/></clipPath>
  </defs>
  <path d="M52 20 V54 C42 60 31 67 31 80 a29 29 0 1 0 58 0 C89 67 78 60 68 54 V20" fill="none" stroke="{ink}" stroke-width="{w}"/>
  <rect x="43" y="9" width="34" height="11" rx="5.5" fill="{ink}"/>
  <g clip-path="url(#rm-bulb)"><path d="M27 77 Q40.5 68.5 54 76 T81 77 T95 77 L95 108 L27 108 Z" fill="url(#rm-grad)"/></g>{liquid_curls}
  <g transform="{tilt}">
    <rect x="-36" y="-9" width="72" height="18" rx="2.5" fill="{paper}" stroke="{ink}" stroke-width="2.4" stroke-linejoin="round"/>
    {hole_marks}
    {sheets}
    <path d="M0 -16 L40 -19 V1 L0 4 Z" fill="{paper}" stroke="{ink}" stroke-width="1.8" stroke-linejoin="round"/>
  </g>{strips}"""


def svg(width: float, height: float, view: str, body: str, title: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width:g}" height="{height:g}" viewBox="{view}" role="img" aria-label="{title}">\n'
        f"  <title>{title}</title>{body}\n</svg>\n"
    )


MARK_VIEW = (20, -52, 96, 168)  # x, y, w, h covering grater, stack and flask


def mark_svg(dark: bool) -> str:
    x, y, w, h = MARK_VIEW
    return svg(w, h, f"{x} {y} {w} {h}", mark_body(dark=dark), "Pactlab Rinse mark")


def lockup(dark: bool, stacked: bool) -> str:
    ink = "#FFFFFF" if dark else NAVY
    bold, regular = font(800), font(400)
    mx, my, mw, mh = MARK_VIEW
    if not stacked:
        size = 150.0
        word, word_w = outline(bold, "pactlab", size, tracking=-0.02)
        scale = 1.4
        gap = 24
        left = mw * scale + gap
        base = mh * scale * 0.46
        small, _ = outline(regular, "rinse", size * 0.88, fit_width=word_w)
        small_base = base + size * 0.8
        height = max(mh * scale, small_base + 8)
        width = left + word_w + 6
        body = f"""
  <g transform="scale({scale}) translate({-mx} {-my})">{mark_body(dark=dark)}
  </g>
  <path transform="translate({left:.1f} {base:.1f})" d="{word}" fill="{ink}"/>
  <path transform="translate({left:.1f} {small_base:.1f})" d="{small}" fill="{INDIGO}"/>"""
        return svg(round(width), round(height), f"0 0 {width:.0f} {height:.0f}", body, "Pactlab Rinse")
    size = 120.0
    word, word_w = outline(bold, "pactlab", size, tracking=-0.02)
    small, small_w = outline(regular, "Rinse", size * 0.5, tracking=0.28)
    scale = 1.7
    width = max(word_w, mh * 0 + mw * scale) + 40
    mark_x = (width - mw * scale) / 2
    base = mh * scale + size * 0.78
    small_base = base + size * 0.5 * 0.9 + 22
    height = small_base + 26
    body = f"""
  <g transform="translate({mark_x:.1f} 0) scale({scale}) translate({-mx} {-my})">{mark_body(dark=dark)}
  </g>
  <path transform="translate({(width - word_w) / 2:.1f} {base:.1f})" d="{word}" fill="{ink}"/>
  <path transform="translate({(width - small_w) / 2:.1f} {small_base:.1f})" d="{small}" fill="{INDIGO}"/>"""
    return svg(round(width), round(height), f"0 0 {width:.0f} {height:.0f}", body, "Pactlab Rinse")


def app_icon() -> str:
    """Compact mark on a white rounded tile, 1024 grid; legible down to 16 px."""
    body = f"""
  <rect width="1024" height="1024" rx="228" fill="#FFFFFF"/>
  <g transform="translate(253 80) scale(5.4) translate(-24 44)">{mark_body(compact=True)}
  </g>"""
    return svg(1024, 1024, "0 0 1024 1024", body, "Pactlab Rinse")


def compact_mark() -> str:
    return svg(96, 160, "24 -44 96 160", mark_body(compact=True), "Pactlab Rinse")


if __name__ == "__main__":
    out = {
        "rinse-mark.svg": mark_svg(False),
        "rinse-mark-dark.svg": mark_svg(True),
        "rinse-mark-compact.svg": compact_mark(),
        "rinse-app-icon.svg": app_icon(),
        "rinse-logo-horizontal.svg": lockup(False, False),
        "rinse-logo-horizontal-dark.svg": lockup(True, False),
        "rinse-logo-stacked.svg": lockup(False, True),
        "rinse-logo-stacked-dark.svg": lockup(True, True),
    }
    for name, text in out.items():
        (HERE / name).write_text(text)
        print("wrote", name)
