import type { Localized } from '@pactlab/ui';
import type { notificationsInbox as source } from '../en/notificationsInbox';

/** Posteingang hinter der Glocke (T-172d): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const notificationsInbox: Localized<typeof source> = {
  home: 'Start',
  title: 'Benachrichtigungen',
  description: 'Was sich bei Ihren Pacts geändert hat. „Sofort handeln“-Einträge werden sofort per E-Mail gesendet; der Rest kommt in Ihre Zusammenfassung. Wählen Sie unter Einstellungen → Benachrichtigungen, wie.',
  markAllRead: 'Alle als gelesen markieren',
  show: 'Anzeigen',
  all: 'Alle',
  unread: 'Ungelesen',
  settings: 'Benachrichtigungseinstellungen',
  nothingUnread: 'Nichts Ungelesenes',
  nothingYet: 'Noch nichts',
  emptyDescription: 'Wenn sich bei einem Ihrer Pacts etwas ändert, erscheint es hier.',
  unreadPrefix: 'Ungelesen:',
  actNow: 'Sofort handeln',
  emailNotes: {
    SENT: 'Per E-Mail gesendet',
    SUPPRESSED: 'Nicht per E-Mail gesendet: Ihre Adresse ist zurückgewiesen worden oder wurde als Spam gemeldet; fragen Sie Ihren Administrator',
    FAILED: 'Die E-Mail konnte nicht zugestellt werden',
    NO_ADDRESS: 'Nicht per E-Mail gesendet: keine E-Mail-Adresse bei Ihrer Anmeldung',
  },
  markReadLabel: '„{title}“ bei {pact} als gelesen markieren',
  markRead: 'Als gelesen markieren',
  openLabel: '„{title}“ bei {pact} öffnen',
  open: 'Öffnen',
  pages: 'Seiten der Benachrichtigungen',
};
