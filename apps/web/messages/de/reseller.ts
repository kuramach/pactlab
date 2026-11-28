import type { Localized } from '@pactlab/ui';
import type { reseller as source } from '../en/reseller';

/** Partnerportal (T-093): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const reseller: Localized<typeof source> = {
  title: 'Partnerportal',
  description: 'Ihre Kunden, Provisionen und Auszahlungen. Sie sehen nur kaufmännische Angaben, nie die Deals oder Dokumente eines Kunden.',
  notReseller: { title: 'Dies ist das Partnerportal', description: 'Es ist für freigegebene Pactlab-Partner. Bewerben Sie sich auf der Seite des Partnerprogramms.' },
  code: { title: 'Ihr Code und Link', code: 'Code', link: 'Empfehlungslink', revoked: 'Dieser Code ist widerrufen.', copy: 'Kopieren' },
  agreement: {
    title: 'Programmvereinbarung',
    accept: 'Vereinbarung akzeptieren',
    accepted: 'Akzeptiert am {date} ({locale}).',
    required: 'Akzeptieren Sie die Vereinbarung, um Auszahlungen zu verbinden.',
    language: 'Sprache',
  },
  balances: { title: 'Saldo', inClearance: 'In Prüfung', payable: 'Fällig', paid: 'Ausgezahlt', empty: 'Noch keine Provisionen.', negative: 'Negativ: Eine Erstattung auf bereits ausgezahlte Provision wird mit Ihrer nächsten Auszahlung verrechnet.' },
  payouts: {
    title: 'Auszahlungen',
    connect: 'Auszahlungen mit Stripe verbinden',
    connected: 'Auszahlungen verbunden.',
    pending: 'Schließen Sie die Einrichtung bei Stripe ab, um Auszahlungen zu erhalten.',
    refresh: 'Einrichtung prüfen',
    transfer: 'Fälligen Betrag in {currency} überweisen',
    none: 'Noch keine Auszahlungen.',
    converted: '{amount} ausgezahlt als {payout} zum Kurs {rate} am {date}',
    fixture: 'Testmodus: Stripe Connect ist in dieser Umgebung nicht aktiviert.',
    finish: 'Einrichtung abschließen (Testmodus)',
    refused: {
      PAYOUT_BELOW_MINIMUM: 'Der fällige Saldo liegt unter dem Auszahlungsminimum.',
      PAYOUT_NOTHING_PAYABLE: 'Noch nichts fällig.',
      PAYOUT_NO_SELF_SERVE_MINIMUM: 'Auszahlungen in dieser Währung werden mit dem Team vereinbart.',
      CONNECT_NOT_READY: 'Verbinden Sie zuerst die Auszahlungen.',
      PAYOUT_IN_PROGRESS: 'Eine Auszahlung läuft bereits.',
    },
  },
  customers: { title: 'Ihre Kunden', empty: 'Ihnen sind noch keine Kunden zugeordnet.', year: 'Jahr {year} zu {rate}% bis {date}', ended: 'Provision beendet', notYet: 'Noch keine Zahlung', selfDealing: 'Ihre eigene Organisation: keine Provision', pager: 'Kundenseiten' },
  statement: { title: 'Abrechnung {period}', customer: 'Kunde', charge: 'Zahlung', rate: 'Satz', amount: 'Provision', state: 'Status', empty: 'Keine Bewegungen in diesem Monat.', kinds: { COMMISSION: 'Provision', REVERSAL: 'Storniert (Erstattung)', CLAWBACK: 'Verrechnet (Erstattung nach Auszahlung)' }, states: { ACCRUED: 'In Prüfung', PAYABLE: 'Fällig', PAID: 'Ausgezahlt' } },
  registrations: { title: 'Deal-Registrierungen', body: 'Registrieren Sie einen benannten Interessenten vor seiner Anmeldung; nach Freigabe ist er für den Registrierungszeitraum Ihnen zugeordnet.', name: 'Interessent', domain: 'Seine E-Mail-Domain', note: 'Notiz (optional)', submit: 'Registrieren', empty: 'Noch keine Registrierungen.', status: { PENDING: 'Ausstehend', APPROVED: 'Freigegeben bis {date}', DENIED: 'Abgelehnt' } },
  strategic: 'Strategischer Partner',
  done: 'Erledigt.',
  claim: { title: 'Ihr Partnerportal öffnen', body: 'Melden Sie sich mit der Adresse an, mit der Sie sich beworben haben, und öffnen Sie dann Ihr Portal.', open: 'Mein Portal öffnen', failed: 'Dieser Link wurde bereits verwendet, ist abgelaufen oder ging an eine andere Adresse.' },
  fixture: { title: 'Stripe Connect (Testmodus)', body: 'Dies ersetzt die Einrichtung bei Stripe in lokalen Läufen und Tests. Es werden keine Bankdaten eingegeben.' },
  customerCode: { title: 'Partnercode', body: 'Über einen Partner zu Pactlab gekommen? Geben Sie vor der Zahlung seinen Code ein.', label: 'Partnercode', submit: 'Code anwenden', tagged: 'Ihre Organisation kam über {partner}.', discount: 'Der Rabatt im ersten Jahr wird im Checkout eingerechnet.', outcomes: { TAGGED: 'Partnercode angewendet.', ALREADY_TAGGED: 'Ihre Organisation ist bereits einem Partner zugeordnet.', SELF_DEALING: 'Dieser Code gehört Ihrer eigenen Organisation; es gilt kein Rabatt.', NONE: 'Diesen Code kennen wir nicht.' } },
};
