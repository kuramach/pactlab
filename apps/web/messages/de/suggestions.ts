import type { Localized } from '@pactlab/ui';
import type { suggestions as source } from '../en/suggestions';

/** Vorschläge eines Pacts (T-172i): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const suggestions: Localized<typeof source> = {
  outcomes: {
    'ok-approved': 'Genehmigt: Es ist jetzt im Pact.',
    'ok-rejected': 'Abgelehnt. Die App sieht Ihren Hinweis.',
    failed: 'Es konnte nicht ausgeführt werden — der Grund steht beim Vorschlag unten. Nichts hat sich geändert.',
    'already-decided': 'Jemand hat darüber bereits entschieden.',
    'invalid-note': 'Halten Sie den Hinweis unter 2.000 Zeichen.',
    forbidden: 'Ihre Rolle kann über Vorschläge in diesem Pact nicht entscheiden.',
  },
  status: { PENDING: 'Wartet auf Sie', FAILED: 'Nicht ausgeführt', APPROVED: 'Genehmigt', REJECTED: 'Abgelehnt', WITHDRAWN: 'Zurückgezogen' },
  levers: { PRICE_REDUCTION: 'Kaufpreisminderung', REMEDIATION_COST: 'Behebungskosten', ESCROW: 'Treuhandeinbehalt', INDEMNITY: 'Freistellung' },
  title: 'Vorschläge verbundener Apps',
  intro: 'KI-Apps, die Sie verbunden haben (z. B. Claude), können eine Kondition zu einem Befund oder eine Dokumentenanfrage vorschlagen. Am Pact ändert sich nichts, bis jemand hier zustimmt, und Beträge stammen immer von Pactlab, nie von der App.',
  empty: {
    title: 'Nichts wartet auf Sie',
    connectable: 'Wenn eine verbundene App in diesem Pact etwas vorschlägt, erscheint es hier zur Genehmigung oder Ablehnung.',
    off: 'Verbundene Apps sind für Ihre Organisation abgeschaltet.',
  },
  waitingAria: 'Wartet auf eine Entscheidung',
  decided: 'Entschieden',
  pagerLabel: 'Seiten der Vorschläge',
  summary: {
    unreadable: 'Ein Vorschlag, der nicht mehr gelesen werden kann',
    term: '{lever} für {finding}',
    request: 'Gegenpartei um {items} bitten',
  },
  card: {
    from: 'Von {client} · {when} UTC',
    termLead: 'Mit der Genehmigung wird Ihren Konditionsentwürfen eine {lever} von {amount} hinzugefügt — das bepreiste Risiko des Befunds in seiner Mitte. {link}',
    openFinding: 'Befund öffnen',
    notPriced: 'Der Befund ist kein akzeptiertes bepreistes Risiko mehr, daher kann dies nur abgelehnt werden.',
    requestLead: 'Mit der Genehmigung wird der Gegenpartei eine Anfrage gesendet nach: {items}.',
    note: 'Hinweis: {note}',
    reasoning: 'Begründung der App: ',
    noteToApp: 'Hinweis an die App (optional)',
    tryAgain: 'Erneut versuchen',
    approve: 'Genehmigen',
    reject: 'Ablehnen',
  },
};
