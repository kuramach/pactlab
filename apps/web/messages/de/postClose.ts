import type { Localized } from '@pactlab/ui';
import type { postClose as source } from '../en/postClose';

/** Post-Close eines Pacts (T-172i): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const postClose: Localized<typeof source> = {
  outcomes: {
    'ok-updated': 'Punkt aktualisiert.',
    invalid: 'Prüfen Sie die Felder des Punkts und versuchen Sie es erneut.',
    conflict: 'Jemand anderes hat diesen Punkt zwischenzeitlich geändert — laden Sie neu und versuchen Sie es erneut.',
    forbidden: 'Ihre Rolle kann Post-Close-Punkte in diesem Pact nicht ändern.',
  },
  refreshed: 'Register aus der Due Diligence aktualisiert: {count} neue(r) Punkt(e).',
  registers: {
    ASSET: { title: 'Zu erhaltende Werte', description: 'Was die Due Diligence als wertbildend gefunden hat — akzeptierte Polster. Prüfen Sie jeden im vorgesehenen Rhythmus.' },
    WATCH: { title: 'Beobachtungspunkte', description: 'Freigaben von Treuhandeinbehalten und Fristen für Freistellungsansprüche aus akzeptierten bepreisten Risiken.' },
    ACTION: { title: 'Maßnahmen', description: 'Bepreiste Behebung und Befunde, die beim Closing noch offen sind.' },
  },
  statuses: { OPEN: 'offen', DONE: 'erledigt', LAPSED: 'verfallen' },
  cadences: { MONTHLY: 'monatlich', QUARTERLY: 'vierteljährlich', ANNUAL: 'jährlich' },
  item: {
    sourceFinding: 'zugehöriger Befund →',
    owner: 'Verantwortlich: {name}',
    notAssigned: 'nicht zugewiesen',
    due: ' · fällig {date}',
    reviewed: ' · geprüft {cadence}',
    note: ' · „{note}“',
    update: 'Aktualisieren',
    status: 'Status',
    open: 'Offen',
    done: 'Erledigt',
    lapsed: 'Verfallen',
    ownerLabel: 'Verantwortlich',
    dueLabel: 'Fällig',
    review: 'Prüfung',
    monthly: 'Monatlich',
    quarterly: 'Vierteljährlich',
    annually: 'Jährlich',
    noteLabel: 'Hinweis',
    save: 'Speichern',
  },
  title: 'Nach dem Closing',
  intro: 'Erhalten und stärken Sie, was gekauft wurde. Diese Register werden beim Closing des Pacts aus der Due Diligence erzeugt — akzeptierte Befunde und bepreiste Risiken; nichts wird neu erfasst.',
  agreed: {
    title: 'Vereinbarte Konditionen',
    description: 'Version {version}, am {date} von beiden Seiten vereinbart.',
    badge: 'Vereinbart v{version}',
  },
  notClosed: { title: 'Noch nicht abgeschlossen', description: 'Die Post-Close-Register werden erzeugt, sobald der Pact auf Abgeschlossen wechselt.' },
  refresh: 'Aus der Due Diligence aktualisieren',
  none: 'Hier nichts aus der Due Diligence.',
};
