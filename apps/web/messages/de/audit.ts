import type { Localized } from '@pactlab/ui';
import type { audit as source } from '../en/audit';

/** Prüfprotokoll (T-172d): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const audit: Localized<typeof source> = {
  home: 'Start',
  title: 'Prüfprotokoll',
  description: 'Jeder sensible Lesezugriff, jede Änderung, Freigabe und Ablehnung in Ihrer Organisation, in einer per Hash verketteten Spur. Zeiten in Ihrer Zeitzone.',
  adminsOnly: 'Nur für Administratoren',
  adminsOnlyDescription: 'Bitten Sie einen Inhaber oder Administrator der Organisation um Zugriff auf das Prüfprotokoll.',
  backHome: 'Zurück zum Start',
  emptyTitle: 'Noch nichts aufgezeichnet',
  emptyDescription: 'Ereignisse erscheinen hier, während Ihr Team arbeitet.',
  columns: { when: 'Wann', who: 'Wer', what: 'Was', deal: 'Deal', outcome: 'Ergebnis' },
  system: 'System',
  organization: 'Organisation',
  outcomes: { SUCCEEDED: 'erfolgreich', ALLOWED: 'erlaubt', DENIED: 'abgelehnt', FAILED: 'fehlgeschlagen' },
  newest: 'Neueste',
  older: 'Ältere',
};
