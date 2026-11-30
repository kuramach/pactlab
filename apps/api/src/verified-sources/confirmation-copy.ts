import { formatAmount, formatDate, type ConfirmationKind } from '@pactlab/domain';
import type { EmailLocale } from '../email-login/email-catalog';

/**
 * The independent confirmation's words (T-200h, ADR 0078 §3e): the email and the single-use form, in the
 * pact's working language. A request is a positive confirmation: it states the figure from the company's
 * records, and the counterparty agrees, states its own figure, or declines. Translations are machine-made
 * and await native review (docs/runbooks/app-translations.md); each is typed against the English, so a
 * missing string fails typecheck.
 */

/** What one request asks, written into its words. */
export interface ConfirmationFacts {
  readonly kind: ConfirmationKind;
  readonly counterparty: string;
  readonly subject: string;
  readonly requestedBy: string;
  readonly amount: string;
  readonly asOf: string | null;
  readonly periodStart: string | null;
  readonly periodEnd: string | null;
}

interface ConfirmationCopy {
  readonly locale: string;
  readonly subject: (requestedBy: string, subject: string) => string;
  readonly heading: string;
  readonly intro: (requestedBy: string, subject: string) => string;
  readonly consented: (subject: string) => string;
  readonly bankBalance: (amount: string, subject: string, counterparty: string, date: string) => string;
  readonly customerRevenue: (amount: string, subject: string, counterparty: string, start: string, end: string) => string;
  readonly open: string;
  readonly expires: (date: string) => string;
  readonly noAccount: string;
  readonly reason: string;
  readonly form: {
    readonly title: string;
    readonly intro: (requestedBy: string, subject: string) => string;
    readonly agree: string;
    readonly disagree: string;
    readonly decline: string;
    readonly amountLabel: string;
    readonly noteLabel: string;
    readonly submit: string;
    readonly closed: string;
    readonly thanks: string;
    readonly expiresOn: (date: string) => string;
  };
}

const en: ConfirmationCopy = {
  locale: 'en-GB',
  subject: (requestedBy, subject) => `Confirmation request from ${requestedBy} about ${subject}`,
  heading: 'Please confirm a figure',
  intro: (requestedBy, subject) => `${requestedBy} is reviewing ${subject} and asks you to confirm one figure directly, without passing through ${subject}.`,
  consented: (subject) => `${subject} has agreed to this request.`,
  bankBalance: (amount, subject, counterparty, date) => `${subject}'s records show a total balance of ${amount} held with ${counterparty} on ${date}. Does this agree with your records?`,
  customerRevenue: (amount, subject, counterparty, start, end) => `${subject}'s records show ${amount} invoiced to ${counterparty} between ${start} and ${end}. Does this agree with your records?`,
  open: 'Answer the request',
  expires: (date) => `The link works once, until ${date}.`,
  noAccount: 'You do not need a Pactlab account. Your answer goes to the requester only.',
  reason: 'You received this because the requester named you as the right contact for this confirmation.',
  form: {
    title: 'Confirmation request',
    intro: (requestedBy, subject) => `${requestedBy} asks you to confirm a figure about ${subject}. ${subject} has agreed to this request.`,
    agree: 'Yes, this agrees with our records',
    disagree: 'No, our records show a different figure',
    decline: 'We cannot answer this request',
    amountLabel: 'The figure in your records',
    noteLabel: 'Anything the requester should know (optional)',
    submit: 'Send the answer',
    closed: 'This request can no longer be answered.',
    thanks: 'Thank you. Your answer has been sent to the requester.',
    expiresOn: (date) => `Open until ${date}.`,
  },
};

const de: ConfirmationCopy = {
  locale: 'de-DE',
  subject: (requestedBy, subject) => `Bestätigungsanfrage von ${requestedBy} zu ${subject}`,
  heading: 'Bitte bestätigen Sie einen Betrag',
  intro: (requestedBy, subject) => `${requestedBy} prüft ${subject} und bittet Sie, einen Betrag direkt zu bestätigen, ohne Umweg über ${subject}.`,
  consented: (subject) => `${subject} hat dieser Anfrage zugestimmt.`,
  bankBalance: (amount, subject, counterparty, date) => `Laut den Unterlagen von ${subject} betrug das Gesamtguthaben bei ${counterparty} am ${date} ${amount}. Stimmt das mit Ihren Unterlagen überein?`,
  customerRevenue: (amount, subject, counterparty, start, end) => `Laut den Unterlagen von ${subject} wurden ${counterparty} vom ${start} bis zum ${end} ${amount} in Rechnung gestellt. Stimmt das mit Ihren Unterlagen überein?`,
  open: 'Anfrage beantworten',
  expires: (date) => `Der Link funktioniert einmal, bis zum ${date}.`,
  noAccount: 'Sie brauchen kein Pactlab-Konto. Ihre Antwort geht nur an den Anfragenden.',
  reason: 'Sie erhalten diese E-Mail, weil der Anfragende Sie als zuständigen Kontakt für diese Bestätigung genannt hat.',
  form: {
    title: 'Bestätigungsanfrage',
    intro: (requestedBy, subject) => `${requestedBy} bittet Sie, einen Betrag zu ${subject} zu bestätigen. ${subject} hat dieser Anfrage zugestimmt.`,
    agree: 'Ja, das stimmt mit unseren Unterlagen überein',
    disagree: 'Nein, unsere Unterlagen zeigen einen anderen Betrag',
    decline: 'Wir können diese Anfrage nicht beantworten',
    amountLabel: 'Der Betrag in Ihren Unterlagen',
    noteLabel: 'Hinweise für den Anfragenden (optional)',
    submit: 'Antwort senden',
    closed: 'Diese Anfrage kann nicht mehr beantwortet werden.',
    thanks: 'Vielen Dank. Ihre Antwort wurde an den Anfragenden gesendet.',
    expiresOn: (date) => `Offen bis zum ${date}.`,
  },
};

const fr: ConfirmationCopy = {
  locale: 'fr-FR',
  subject: (requestedBy, subject) => `Demande de confirmation de ${requestedBy} concernant ${subject}`,
  heading: 'Merci de confirmer un montant',
  intro: (requestedBy, subject) => `${requestedBy} examine ${subject} et vous demande de confirmer un montant directement, sans passer par ${subject}.`,
  consented: (subject) => `${subject} a accepté cette demande.`,
  bankBalance: (amount, subject, counterparty, date) => `Selon les registres de ${subject}, le solde total détenu auprès de ${counterparty} au ${date} s’élève à ${amount}. Ce montant correspond-il à vos registres ?`,
  customerRevenue: (amount, subject, counterparty, start, end) => `Selon les registres de ${subject}, ${amount} ont été facturés à ${counterparty} du ${start} au ${end}. Ce montant correspond-il à vos registres ?`,
  open: 'Répondre à la demande',
  expires: (date) => `Le lien fonctionne une seule fois, jusqu’au ${date}.`,
  noAccount: 'Vous n’avez pas besoin d’un compte Pactlab. Votre réponse est transmise uniquement au demandeur.',
  reason: 'Vous recevez ce message car le demandeur vous a désigné comme le bon contact pour cette confirmation.',
  form: {
    title: 'Demande de confirmation',
    intro: (requestedBy, subject) => `${requestedBy} vous demande de confirmer un montant concernant ${subject}. ${subject} a accepté cette demande.`,
    agree: 'Oui, cela correspond à nos registres',
    disagree: 'Non, nos registres indiquent un autre montant',
    decline: 'Nous ne pouvons pas répondre à cette demande',
    amountLabel: 'Le montant dans vos registres',
    noteLabel: 'Précisions pour le demandeur (facultatif)',
    submit: 'Envoyer la réponse',
    closed: 'Il n’est plus possible de répondre à cette demande.',
    thanks: 'Merci. Votre réponse a été transmise au demandeur.',
    expiresOn: (date) => `Ouvert jusqu’au ${date}.`,
  },
};

const ja: ConfirmationCopy = {
  locale: 'ja-JP',
  subject: (requestedBy, subject) => `${requestedBy}より${subject}に関する確認のご依頼`,
  heading: '金額のご確認のお願い',
  intro: (requestedBy, subject) => `${requestedBy}は${subject}を調査しており、${subject}を介さずに、ある金額を直接ご確認いただくようお願いしています。`,
  consented: (subject) => `${subject}はこのご依頼に同意しています。`,
  bankBalance: (amount, subject, counterparty, date) => `${subject}の記録では、${date}時点で${counterparty}に預けている残高の合計は${amount}です。貴社の記録と一致しますか。`,
  customerRevenue: (amount, subject, counterparty, start, end) => `${subject}の記録では、${start}から${end}までに${counterparty}へ${amount}を請求しています。貴社の記録と一致しますか。`,
  open: 'ご依頼に回答する',
  expires: (date) => `このリンクは${date}まで、一度だけご利用いただけます。`,
  noAccount: 'Pactlabのアカウントは不要です。ご回答は依頼者にのみ届きます。',
  reason: '依頼者が本確認の担当窓口として貴社をご指定されたため、このメールをお送りしています。',
  form: {
    title: '確認のご依頼',
    intro: (requestedBy, subject) => `${requestedBy}より、${subject}に関する金額のご確認をお願いしています。${subject}はこのご依頼に同意しています。`,
    agree: 'はい、当社の記録と一致します',
    disagree: 'いいえ、当社の記録では金額が異なります',
    decline: 'このご依頼には回答できません',
    amountLabel: '貴社の記録上の金額',
    noteLabel: '依頼者へのご連絡事項（任意）',
    submit: '回答を送信する',
    closed: 'このご依頼には、もう回答できません。',
    thanks: 'ありがとうございました。ご回答を依頼者にお送りしました。',
    expiresOn: (date) => `${date}まで受け付けています。`,
  },
};

export const CONFIRMATION_COPY: Readonly<Record<EmailLocale, ConfirmationCopy>> = { en, de, fr, ja };

const date = (copy: ConfirmationCopy, iso: string) => formatDate(iso, { locale: copy.locale, style: 'long' });

/** The question itself, with the figure written in the request's language. */
export function confirmationQuestion(locale: EmailLocale, facts: ConfirmationFacts, currency: string): string {
  const copy = CONFIRMATION_COPY[locale];
  const amount = formatAmount(facts.amount, currency, { locale: copy.locale });
  return facts.kind === 'BANK_BALANCE'
    ? copy.bankBalance(amount, facts.subject, facts.counterparty, date(copy, facts.asOf ?? ''))
    : copy.customerRevenue(amount, facts.subject, facts.counterparty, date(copy, facts.periodStart ?? ''), date(copy, facts.periodEnd ?? ''));
}

export function confirmationDate(locale: EmailLocale, iso: string): string {
  return date(CONFIRMATION_COPY[locale], iso);
}
