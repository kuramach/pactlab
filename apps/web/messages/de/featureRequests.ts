import type { Localized } from '@pactlab/ui';
import type { featureRequests as source } from '../en/featureRequests';

/** Einstellungen → Ihre Funktionswünsche (T-176). */
export const featureRequests: Localized<typeof source> = {
  breadcrumbs: { home: 'Start', settings: 'Einstellungen' },
  title: 'Ihre Funktionswünsche',
  description: 'Was Sie im Hilfe-Chat gewünscht haben und was das Team entschieden hat. „Genehmigt“ heißt: Es gibt eine Aufgabe, kein Datum.',
  seeAll: 'Alle ansehen',
  empty: { title: 'Noch keine Wünsche', description: 'Bitten Sie den Hilfe-Chat um etwas, das Pactlab noch nicht kann. Bestätigen Sie es, wird es hier für das Team festgehalten.' },
  pager: 'Seiten der Wünsche',
  status: {
    SUBMITTED: { label: 'Eingereicht', detail: 'Das Team hat Ihren Wunsch und schaut ihn sich an.' },
    IN_TRIAGE: { label: 'In Prüfung', detail: 'Das Team prüft ihn gerade.' },
    NEEDS_INFO: { label: 'Wir haben eine Frage', detail: 'Das Team hat Ihnen eine Frage gestellt. Ihre Antwort öffnet den Wunsch erneut.' },
    APPROVED: { label: 'Genehmigt', detail: 'Dafür gibt es eine Aufgabe. Das ist kein Termin: Sie wird umgesetzt, wenn sie eingeplant ist.' },
    DECLINED: { label: 'Abgelehnt', detail: 'Das Team hat entschieden, dies nicht umzusetzen.' },
    SHIPPED: { label: 'Ausgeliefert', detail: 'Es ist gebaut und verfügbar.' },
  },
  askedOn: 'gewünscht am {date}',
  updatedOn: 'aktualisiert am {date}',
  reason: 'Die Begründung des Teams:',
  task: 'Dafür gibt es die Aufgabe {task}.',
  whatsNew: 'In „Neu“ ansehen',
  teamAsks: 'Das Team fragt: {question}',
  answerLabel: 'Die Frage zu {reference} beantworten',
  send: 'Antwort senden',
};
