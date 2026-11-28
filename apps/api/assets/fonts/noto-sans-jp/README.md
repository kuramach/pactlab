# Noto Sans JP (embedded in Japanese documents)

Japanese reports, IC packs, term sheets and letters of intent embed this font, subset to the glyphs each
document uses (`@pdf-lib/fontkit`). The brand fonts (Manrope, Inter, Source Serif) carry no Japanese
glyphs (T-174c, approved by Kumar 2026-11-28).

- **Font:** Noto Sans JP, version 2.004 (`head.fontRevision` 2.004), Regular and Bold.
- **Licence:** SIL Open Font License 1.1 (`OFL.txt`, copied unchanged from the release). Reserved Font
  Name: "Source". Checked 2026-11-28 against the official sources: the release's `LICENSE` and Google
  Fonts' `ofl/notosansjp/OFL.txt` and `METADATA.pb` (`license: "OFL"`, source repository
  `notofonts/noto-cjk`).
- **Source:** `notofonts/noto-cjk`, release `Sans2.004` (published 2022-01-27), asset
  `16_NotoSansJP.zip`, sha256 `2bbdd2c20f30670b39ca735c96d75f1fdabdb348103e43b820cf17701fd22b18`.
  Files `NotoSansJP-Regular.otf` (sha256 `dff723ba59d57d136764a04b9b2d03205544f7cd785a711442d6d2d085ac5073`) and `NotoSansJP-Bold.otf`
  (sha256 `1b0edfb500b73a4fa8a4fcaae1bbbd403994e08e73e3e0da37e70d3853f42c5f`).

## Why the files here differ from the release

fontkit's CFF subsetter loses glyphs that use the release's CID-keyed subroutines (seen as missing
kanji in a rendered PDF). The files here are the release fonts **desubroutinized**, which keeps every
glyph outline, character mapping and name record and only expands subroutines in place. CFF hints are
dropped (fontkit cannot parse the desubroutinized hint masks; PDF viewers do not need them). Under the
OFL this is a Modified Version; it keeps the name "Noto Sans JP", which does not use the Reserved Font
Name.

Made with fontTools 4.60.1, deterministically (re-running gives the same bytes):

```sh
pyftsubset NotoSansJP-Regular.otf --glyphs='*' --unicodes='*' --desubroutinize --name-IDs='*' \
  --name-languages='*' --layout-features='*' --notdef-outline --no-hinting \
  --output-file=NotoSansJP-Regular.otf   # and the same for Bold
```

| File | sha256 |
|---|---|
| `NotoSansJP-Regular.otf` | `ec281ebc9f9d64d019eb95766335d8160937816efc4f63d8c51ae764dc344f34` |
| `NotoSansJP-Bold.otf` | `99aab8f75bbf4722710079a20cbbe195d0fd4f74dcabe60e90ee75f82b65561c` |

Both keep all 17,936 glyphs and 16,732 mapped characters of the release. A WOFF wrapper was tried and
refused by fontkit's CFF reader, so the files are plain OpenType.

Upgrading: take a newer `notofonts/noto-cjk` Sans release, repeat the command, update the hashes here
and in `THIRD-PARTY-NOTICES.md`, and run `apps/api/src/document-copy/document-copy.test.ts`.
