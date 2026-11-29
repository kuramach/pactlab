import type { Localized } from '@pactlab/ui';
import type { marketing as source } from '../en/marketing';

/** Marketing (T-088): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const marketing: Localized<typeof source> = {
  checkEmail: {
    back: 'Zurück zur Seite',
    sent: { title: 'Prüfen Sie Ihr Postfach', body: 'Wenn die Adresse stimmt, ist eine E-Mail mit einem Link zum Herunterladen Ihres Leitfadens unterwegs. Öffnen Sie sie und bestätigen Sie mit der Schaltfläche. Der Link gilt 7 Tage.' },
    closed: { title: 'Die Leitfäden sind noch nicht verfügbar', body: 'Die Leitfäden können noch nicht angefordert werden. Es wurde nichts gespeichert und keine E-Mail gesendet.' },
    retry: { title: 'Die E-Mail konnte nicht gesendet werden', body: 'Beim Senden Ihres Leitfadens ist etwas schiefgegangen. Bitte versuchen Sie es in einigen Minuten erneut.' },
    invalid: { title: 'Prüfen Sie das Formular', body: 'Die E-Mail-Adresse oder der Leitfaden wurde nicht erkannt. Gehen Sie zurück und versuchen Sie es erneut.' },
  },
  confirm: {
    title: 'Bestätigen und herunterladen',
    body: 'Bestätigen Sie, dass dies Ihre E-Mail-Adresse ist, um Ihren Leitfaden herunterzuladen.',
    submit: 'Bestätigen und herunterladen',
    readyTitle: 'Ihr Leitfaden ist bereit',
    readyBody: 'Laden Sie ihn unten herunter. Dieser Link funktioniert 7 Tage ab Ihrer Anfrage.',
    download: 'Leitfaden herunterladen (PDF)',
    runAPact: 'Einen Pact durchspielen',
    invalidTitle: 'Dieser Link funktioniert nicht mehr',
    invalidBody: 'Er ist möglicherweise abgelaufen (Links gelten 7 Tage) oder wurde durch einen neueren ersetzt. Fordern Sie den Leitfaden auf der Website erneut an.',
  },
  unsubscribe: {
    title: 'Leitfaden-E-Mails abbestellen',
    body: 'Die kurze E-Mail-Reihe zu Ihrem Leitfaden beenden.',
    submit: 'Abbestellen',
    doneTitle: 'Sie sind abgemeldet',
    doneBody: 'An diese Adresse werden keine Leitfaden-E-Mails mehr gesendet, und wir speichern sie nicht mehr.',
    invalidTitle: 'Dieser Link wurde nicht erkannt',
    invalidBody: 'Verwenden Sie den Abmeldelink in der neuesten E-Mail oder antworten Sie darauf, dann tragen wir Sie von Hand aus.',
  },
  leads: {
    title: 'Leads',
    captureOn: 'Leitfaden-Anfragen: an',
    captureOff: 'Leitfaden-Anfragen: aus',
    nurtureOn: 'Nurture-E-Mails: an',
    nurtureOff: 'Nurture-E-Mails: aus',
    requested: 'Angefordert',
    confirmed: 'Bestätigt',
    unsubscribed: 'Abgemeldet',
    export: 'Bestätigte Leads exportieren (CSV)',
    exportNote: 'Der Export enthält Adressen und wird im Audit-Log erfasst. Importieren Sie ihn in die Pipeline-Tabelle und löschen Sie die Datei.',
    bySegment: 'Leads nach Zielgruppe',
    byMagnet: 'Leads nach Leitfaden',
    byStep: 'Abonnierte Leads nach gesendeten E-Mails',
    audience: 'Zielgruppe',
    guide: 'Leitfaden',
    emailsSent: 'Gesendete E-Mails',
    leadsColumn: 'Leads',
    none: 'Noch keine bestätigten Leads.',
    stepOf: '{step} von 5',
  },
};
