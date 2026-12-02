import type { Localized } from '@pactlab/ui';
import type { publicListing as source } from '../en/publicListing';

/** Öffentliche Pact-Seite (T-172c): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const publicListing: Localized<typeof source> = {
  errors: {
    details: 'Geben Sie Ihren Namen, Ihre Firma, eine gültige E-Mail-Adresse und Ihr Interesse an, und stimmen Sie dem Hinweis unter dem Formular zu.',
    unavailable: 'Wir konnten die Bestätigungs-E-Mail gerade nicht senden, daher wurde Ihre Anfrage nicht abgeschickt. Bitte versuchen Sie es in einigen Minuten erneut.',
  },
  intents: {
    STRATEGIC: 'Ein Unternehmen, das aus strategischen Gründen kauft',
    FINANCIAL: 'Ein Fonds oder Finanzinvestor',
    INDIVIDUAL: 'Eine Privatperson als Käufer',
    ADVISER: 'Ein Berater im Auftrag eines Käufers',
  },
  form: {
    title: 'Zugang anfragen',
    description: 'Der Verkäufer prüft jede Anfrage. Bei Zustimmung unterzeichnen Sie ein NDA und sehen dann die Details.',
    name: 'Ihr Name',
    firm: 'Firma',
    email: 'Geschäftliche E-Mail',
    intent: 'Sie sind',
    chooseOne: 'Bitte wählen',
    message: 'Nachricht an den Verkäufer (optional)',
    website: 'Website',
    consent: 'Ich stimme zu, dass der Verkäufer meinen Namen, meine Firma, meine E-Mail und meine Nachricht sieht, um über meine Anfrage zu entscheiden.',
    submit: 'Anfrage senden',
  },
  brand: 'Pactlab',
  sent: {
    title: 'Prüfen Sie Ihre E-Mails',
    description: 'Wir haben einen Link zur Bestätigung Ihrer Adresse gesendet. Ihre Anfrage erreicht den Verkäufer, sobald Sie sie bestätigen. Der Verkäufer prüft jede Anfrage; bei Zustimmung erhalten Sie eine Einladung, das NDA zu unterzeichnen und mehr zu sehen.',
  },
  confirm: {
    pageTitle: 'Anfrage bestätigen — Pactlab',
    sentTitle: 'Anfrage an den Verkäufer gesendet',
    sentDescription: 'Der Verkäufer prüft jede Anfrage. Wenn er Ihre annimmt, erhalten Sie per E-Mail eine Einladung, das NDA zu unterzeichnen und die Details zu sehen.',
    invalidTitle: 'Dieser Link funktioniert nicht mehr',
    invalidDescription: 'Er wurde möglicherweise schon verwendet oder ist abgelaufen (Links gelten 7 Tage). Öffnen Sie die Pact-Seite erneut, um eine neue Anfrage zu senden.',
    title: 'Anfrage bestätigen',
    description: 'Bestätigen Sie, dass dies Ihre E-Mail-Adresse ist. Ihre Anfrage geht dann an den Verkäufer.',
    submit: 'Meine Anfrage bestätigen',
  },
  preview: {
    pageTitle: 'Vorschau — Pactlab',
    nothing: 'Es gibt noch nichts zur Vorschau.',
    backToPage: 'Zurück zur öffentlichen Seite',
    published: 'Vorschau — so sehen Besucher die Seite jetzt.',
    notPublished: 'Vorschau — nicht veröffentlicht, Besucher können dies noch nicht sehen.',
    backToEditing: 'Zurück zur Bearbeitung',
  },
  teaser: {
    label: 'Pact-Teaser',
    pictures: 'Bilder und Video',
    morePictures: 'Weitere Bilder',
    pictureOf: 'Bild des Unternehmens',
    video: 'Video',
    from: 'Ab {amount}',
    forSale: 'Zum Verkauf',
    confidential: 'Vertraulicher Verkauf',
    sector: 'Branche',
    region: 'Region',
    size: 'Größe',
    asking: 'Angebotspreis',
    property: 'Immobilie',
    source: 'Quelle: {sources}.',
    highlights: 'Highlights',
  },
};
