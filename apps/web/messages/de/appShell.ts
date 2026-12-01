import type { Localized } from '@pactlab/ui';
import type { appShell as source } from '../en/appShell';

/** App-Rahmen (T-172d): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const appShell: Localized<typeof source> = {
  version: 'Version',
  product: 'Pactlab',
  error: {
    title: 'Etwas ist schiefgelaufen.',
    logged: 'Wir haben es automatisch protokolliert',
    reference: 'Referenz',
    keepWorking: '. Sie können weiterarbeiten oder es erneut versuchen.',
    tryAgain: 'Erneut versuchen',
    tellUs: 'Sagen Sie uns, was Sie getan haben',
    updatedTitle: 'Pactlab wurde aktualisiert.',
    updatedBody: 'Diese Seite wurde mit einer früheren Version geöffnet, deshalb konnte die Aktion nicht ausgeführt werden. Nichts wurde gespeichert. Laden Sie neu und versuchen Sie es noch einmal.',
    refresh: 'Neu laden',
  },
  helpMenu: { button: 'Hilfe und Feedback', help: 'Fragen, wie Pactlab funktioniert', whatsNew: 'Neuigkeiten', bug: 'Fehler melden' },
  bugReporter: {
    button: 'Fehler melden',
    buttonLogged: 'Fehler melden (ein Fehler wurde gerade protokolliert)',
    buttonLoggedHint: 'Ein Fehler wurde automatisch protokolliert. Klicken Sie, um Details zu ergänzen.',
    sent: 'Danke — Meldung {reference} gesendet',
    follow: 'Den Status verfolgen Sie unter Einstellungen → Gemeldete Fehler.',
    close: 'Schließen',
    titleError: 'Etwas ist schiefgelaufen — erzählen Sie uns mehr',
    fields: { title: 'Titel', whatHappened: 'Was passiert ist', expected: 'Was Sie erwartet haben', severity: 'Schweregrad' },
    severity: { LOW: 'Niedrig', MEDIUM: 'Mittel', HIGH: 'Hoch', BLOCKER: 'Blockierend — ich komme nicht weiter' },
    attach: 'Diesen Screenshot der Seite anhängen',
    screenshotAlt: 'Screenshot der Seite, der angehängt wird',
    screenshotNote: 'Nur die Seite dieser App, ohne Passwortfelder und private Werte.',
    noScreenshot: 'Von dieser Seite konnte kein Screenshot erstellt werden; die Meldung enthält trotzdem, wo Sie waren.',
    attached: 'Automatisch angehängt: die aktuelle Seite, Browser, App-Version und Uhrzeit. Nie Passwörter oder Tokens.',
    sending: 'Wird gesendet …',
    send: 'Meldung senden',
    cancel: 'Abbrechen',
  },
};
