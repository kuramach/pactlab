import type { Localized } from '@pactlab/ui';
import type { lenses as source } from '../en/lenses';

/** Pack-Linsen (T-218): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const lenses: Localized<typeof source> = {
  help: { appliesWhen: 'Gilt, wenn', example: 'Zum Beispiel', evidenceAsked: 'Fordert an', whenOn: 'Wenn eingeschaltet', version: 'Version {version}' },
  on: 'An',
  off: 'Aus',
  sources: {
    PLATFORM_DEFAULT: 'Standard von Pactlab',
    ORG_DEFAULT: 'Standard Ihrer Organisation',
    PACT_CREATION: 'Beim Start des Pacts gewählt',
    PACT_OVERRIDE: 'Für diesen Pact geändert',
  },
  pact: {
    title: 'Linsen',
    description: 'Optionale Analysen für Dealformen, die dieser Pact haben kann. Eine ausgeschaltete Linse prüft nichts und fordert nichts an; die Standards Ihrer Organisation setzen die Vorgaben.',
    defaultIs: 'Standard: {state}',
    setBy: '{name} am {date}',
    reason: 'Grund: {reason}',
    reasonLabel: 'Warum ändern Sie das? (wird mit Ihrem Namen gespeichert)',
    switchOn: 'Für diesen Pact einschalten',
    switchOff: 'Für diesen Pact ausschalten',
    readOnly: 'Nur wer den Pact bearbeiten darf, ändert eine Linse.',
    someone: 'Jemand',
  },
  org: {
    title: 'Pack-Linsen',
    description: 'Welche Linsen bei neuen Pacts Ihrer Organisation je Unternehmensart standardmäßig an sind. Ein Pact kann eine davon mit Begründung ändern.',
    adminOnly: 'Nur Inhaber oder Admins der Organisation ändern diese Standards.',
    turnOn: 'Standardmäßig an',
    turnOff: 'Standardmäßig aus',
    empty: 'Noch keine Unternehmensart hat Linsen zur Auswahl.',
  },
  wizard: {
    intro: 'Jede Linse ist ein optionaler Satz von Prüfungen für eine Dealform. Die Standards Ihrer Organisation sind ausgewählt; Sie können jede später auf der Seite Quellen des Pacts ändern.',
    keepDefaults: 'Nicht sicher — Standards behalten',
    defaultIs: 'Standard: {state}',
    review: 'Linsen',
    reviewNone: 'Keine Linse an: nur die Kernprüfungen des Packs.',
  },
  run: {
    title: 'Linsen dieses Laufs',
    none: 'Keine Linsen: nur die Kernprüfungen des Packs.',
    before: 'Lauf vor der Erfassung von Linsen.',
  },
  ic: {
    title: 'Aktive Linsen',
    description: 'Die optionalen Analysen dieses Pacts, und warum eine vom Standard Ihrer Organisation abweicht.',
    none: 'Keine an: nur die Kernprüfungen des Packs.',
  },
};
