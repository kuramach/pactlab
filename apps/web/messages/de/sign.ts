import type { Localized } from '@pactlab/ui';
import type { sign as source } from '../en/sign';

/** Eingebettete Unterzeichnung (T-172i): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const sign: Localized<typeof source> = {
  reasons: {
    conflict: 'Dieser Umschlag ist nicht mehr zur Unterzeichnung offen, oder Sie sind noch nicht an der Reihe (der Käufer unterzeichnet zuerst).',
    forbidden: 'Nur die für Ihre Seite benannte zeichnungsberechtigte Person unterzeichnet diesen Umschlag.',
    unavailable: 'Der Signaturdienst ist gerade nicht erreichbar. Nichts ist verloren: Versuchen Sie es in einigen Minuten erneut.',
  },
  notFound: { title: 'Nicht gefunden', description: 'Öffnen Sie die Unterzeichnung aus dem Pact.' },
  failed: {
    title: 'Unterzeichnung konnte nicht geöffnet werden',
    fallback: 'Beim Öffnen der Unterzeichnungssitzung ist etwas schiefgelaufen. Nichts wurde unterzeichnet; gehen Sie zurück und versuchen Sie es erneut.',
    loi: 'Absichtserklärung',
    closing: 'Closing',
  },
  intro: 'Unterzeichnen Sie unten. Danach kehren Sie zum Pact zurück; das unterzeichnete Dokument und sein Zertifikat werden dort gespeichert.',
  leave: 'Ohne Unterzeichnung verlassen',
  frameTitle: 'Unterzeichnungssitzung',
  returning: 'Zurück zum Pact …',
  continue: 'Weiter',
};
