import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BrandFont } from '@pactlab/domain';
import type { PDFFont } from 'pdf-lib';
import { brandFontFile } from '../brand/document-brand';
import { DE_DOCUMENTS } from './de';
import { EN_DOCUMENTS, resolveDocumentLanguage, type DocumentCopy, type DocumentLanguage } from './document-copy';
import { FR_DOCUMENTS } from './fr';
import { JA_DOCUMENTS } from './ja';

/** Every document language's catalog; a language without one fails typecheck. */
export const DOCUMENT_CATALOGS = { en: EN_DOCUMENTS, de: DE_DOCUMENTS, fr: FR_DOCUMENTS, ja: JA_DOCUMENTS } as const satisfies Record<DocumentLanguage, DocumentCopy>;

export function documentCopy(language: DocumentLanguage): DocumentCopy {
  return DOCUMENT_CATALOGS[language];
}

/** The pact's working language, else the organization's default, else English: the language a pact's documents are written in. */
export function pactDocumentCopy(workingLanguage: string | null | undefined, organizationDefault: string | null | undefined): DocumentCopy {
  return documentCopy(resolveDocumentLanguage(workingLanguage, organizationDefault));
}

/**
 * Noto Sans JP (SIL OFL 1.1), from notofonts/noto-cjk release Sans2.004, desubroutinized so fontkit
 * subsets every glyph (assets/fonts/noto-sans-jp/README.md). Embedded subset, only in Japanese
 * documents: the brand fonts carry no Japanese glyphs.
 */
const NOTO_SANS_JP = {
  regular: resolve(import.meta.dirname, '../../assets/fonts/noto-sans-jp/NotoSansJP-Regular.otf'),
  bold: resolve(import.meta.dirname, '../../assets/fonts/noto-sans-jp/NotoSansJP-Bold.otf'),
};
const notoCache = new Map<string, Buffer>();

/** The font file a document embeds: the brand's (or Manrope) for Latin languages, Noto Sans JP for Japanese. */
export function documentFontFile(language: DocumentLanguage, font: BrandFont | null | undefined, weight: 400 | 600 | 700): Buffer {
  if (language !== 'ja') return brandFontFile(font ?? 'MANROPE', weight);
  const path = weight === 400 ? NOTO_SANS_JP.regular : NOTO_SANS_JP.bold;
  let bytes = notoCache.get(path);
  if (!bytes) {
    bytes = readFileSync(path);
    notoCache.set(path, bytes);
  }
  return bytes;
}

/**
 * Text as an embedded font can draw it: thin and narrow no-break spaces (French digit grouping) become
 * the no-break space every font carries, and a character the font lacks becomes "?", never dropped.
 */
export function drawable(text: string, font: PDFFont, supported = new Set(font.getCharacterSet())): string {
  return [...text.replace(/[\u202f\u2009]/g, '\u00a0')].map((char) => (supported.has(char.codePointAt(0) ?? 0) ? char : '?')).join('');
}

/** Lines no wider than `width`: broken at spaces, and inside a run with none (Japanese) wherever it must. */
export function wrapLines(text: string, font: PDFFont, size: number, width: number): string[] {
  const fits = (value: string) => font.widthOfTextAtSize(value, size) <= width;
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/[ \t\r\n]+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    let rest = word;
    while (!fits(rest) && [...rest].length > 1) {
      const chars = [...rest];
      let cut = chars.length - 1;
      while (cut > 1 && !fits(chars.slice(0, cut).join(''))) cut -= 1;
      lines.push(chars.slice(0, cut).join(''));
      rest = chars.slice(cut).join('');
    }
    line = rest;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}
