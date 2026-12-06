'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { englishOnlyReader, HTML_LANG, isEnglishOnlyPath, type TranslatedLocale } from '../lib/i18n/locales';

/**
 * On a page kept in English on purpose (T-214l: API, legal, Academy), one line in the reader's language saying so.
 * The reader's language is the page they came from (`?from=de`, which every marked link from a translation
 * carries), else the language they chose in the menu. Nothing shows for a reader of English.
 */
export function EnglishOnlyNote({ notes }: { notes: Readonly<Record<TranslatedLocale, string>> }) {
  const pathname = usePathname();
  const [reader, setReader] = useState<TranslatedLocale | null>(null);
  useEffect(() => {
    setReader(englishOnlyReader(window.location.search, document.cookie));
  }, [pathname]);
  if (!reader || !isEnglishOnlyPath(pathname ?? '')) return null;
  return (
    <p role="note" lang={HTML_LANG[reader]} className="bg-mist px-6 py-3 text-center text-sm font-semibold text-foreground">
      {notes[reader]}
    </p>
  );
}
