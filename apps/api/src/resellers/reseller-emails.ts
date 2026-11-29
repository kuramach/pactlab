import type { ResellerLanguageValue } from '@pactlab/contracts';
import type { OutboundEmail } from '../email-login/email-sender';

/**
 * What an applicant is told (T-093 Part 4). These go to prospects and new partners, so they carry no
 * program figure: the numbers live only in the signed-in portal's agreement.
 */
const COPY: Record<ResellerLanguageValue, {
  receivedSubject: string;
  received: (name: string) => string[];
  approvedSubject: string;
  approved: (name: string) => string[];
  open: string;
  decidedSubject: string;
  rejected: (name: string) => string[];
  info: (name: string) => string[];
  note: (note: string) => string;
}> = {
  en: {
    receivedSubject: 'We received your Pactlab partner application',
    received: (name) => [`Hello ${name},`, 'Thank you for applying to the Pactlab partner program. We review every application and will write to you with our decision.'],
    approvedSubject: 'Welcome to the Pactlab partner program',
    approved: (name) => [`Hello ${name},`, 'Your application is approved. Sign in to Pactlab with this address and open your partner portal to read and accept the program agreement, get your code and referral link, and connect your payouts.', 'Before you talk to clients, watch the four training modules and pass the certification exam there: your code and link activate when you pass.', 'The link works once and for 14 days.'],
    open: 'Open your partner portal',
    decidedSubject: 'Your Pactlab partner application',
    rejected: (name) => [`Hello ${name},`, 'Thank you for your interest. We are not able to approve your application at this time.'],
    info: (name) => [`Hello ${name},`, 'We need a little more information before we can decide on your application. Please reply to this email.'],
    note: (note) => `Our note: ${note}`,
  },
  de: {
    receivedSubject: 'Wir haben Ihre Pactlab-Partnerbewerbung erhalten',
    received: (name) => [`Hallo ${name},`, 'vielen Dank für Ihre Bewerbung zum Pactlab-Partnerprogramm. Wir prüfen jede Bewerbung und melden uns mit unserer Entscheidung.'],
    approvedSubject: 'Willkommen im Pactlab-Partnerprogramm',
    approved: (name) => [`Hallo ${name},`, 'Ihre Bewerbung ist genehmigt. Melden Sie sich mit dieser Adresse bei Pactlab an und öffnen Sie Ihr Partnerportal: Dort lesen und akzeptieren Sie die Vereinbarung, erhalten Code und Empfehlungslink und verbinden Ihre Auszahlungen.', 'Bevor Sie mit Kunden sprechen, sehen Sie sich dort die vier Schulungsmodule an und bestehen die Zertifizierungsprüfung: Code und Link werden mit dem Bestehen aktiv.', 'Der Link funktioniert einmal und 14 Tage lang.'],
    open: 'Partnerportal öffnen',
    decidedSubject: 'Ihre Pactlab-Partnerbewerbung',
    rejected: (name) => [`Hallo ${name},`, 'vielen Dank für Ihr Interesse. Wir können Ihre Bewerbung derzeit leider nicht genehmigen.'],
    info: (name) => [`Hallo ${name},`, 'wir benötigen noch einige Angaben, bevor wir über Ihre Bewerbung entscheiden. Bitte antworten Sie auf diese E-Mail.'],
    note: (note) => `Unser Hinweis: ${note}`,
  },
  fr: {
    receivedSubject: 'Nous avons reçu votre candidature partenaire Pactlab',
    received: (name) => [`Bonjour ${name},`, 'Merci pour votre candidature au programme partenaire Pactlab. Nous examinons chaque candidature et vous écrirons avec notre décision.'],
    approvedSubject: 'Bienvenue dans le programme partenaire Pactlab',
    approved: (name) => [`Bonjour ${name},`, 'Votre candidature est acceptée. Connectez-vous à Pactlab avec cette adresse et ouvrez votre portail partenaire pour lire et accepter le contrat, obtenir votre code et votre lien de parrainage, et connecter vos versements.', 'Avant de parler à des clients, regardez-y les quatre modules de formation et réussissez l’examen de certification : votre code et votre lien s’activent à la réussite.', 'Le lien fonctionne une fois, pendant 14 jours.'],
    open: 'Ouvrir votre portail partenaire',
    decidedSubject: 'Votre candidature partenaire Pactlab',
    rejected: (name) => [`Bonjour ${name},`, 'Merci de votre intérêt. Nous ne pouvons pas accepter votre candidature pour le moment.'],
    info: (name) => [`Bonjour ${name},`, 'Il nous faut quelques informations de plus avant de décider. Merci de répondre à cet e-mail.'],
    note: (note) => `Notre remarque : ${note}`,
  },
  ja: {
    receivedSubject: 'Pactlab パートナー申請を受け付けました',
    received: (name) => [`${name} 様`, 'Pactlab パートナープログラムへのお申し込みありがとうございます。すべての申請を審査し、結果をご連絡します。'],
    approvedSubject: 'Pactlab パートナープログラムへようこそ',
    approved: (name) => [`${name} 様`, '申請が承認されました。このアドレスで Pactlab にサインインし、パートナーポータルで契約の確認と同意、コードと紹介リンクの取得、支払い口座の接続を行ってください。', 'クライアントと話す前に、ポータルで 4 つの研修モジュールを視聴し、認定試験に合格してください。合格するとコードとリンクが有効になります。', 'リンクは1回限り、14日間有効です。'],
    open: 'パートナーポータルを開く',
    decidedSubject: 'Pactlab パートナー申請について',
    rejected: (name) => [`${name} 様`, 'ご関心をお寄せいただきありがとうございます。今回は申請を承認できませんでした。'],
    info: (name) => [`${name} 様`, '判断の前に追加の情報が必要です。このメールにご返信ください。'],
    note: (note) => `備考：${note}`,
  },
};

export const resellerEmails = {
  received(to: string, name: string, language: ResellerLanguageValue): OutboundEmail {
    const c = COPY[language];
    const paragraphs = c.received(name);
    return { to, subject: c.receivedSubject, text: paragraphs.join('\n\n'), content: { heading: c.receivedSubject, paragraphs } };
  },
  approved(to: string, name: string, language: ResellerLanguageValue, link: string): OutboundEmail {
    const c = COPY[language];
    const paragraphs = c.approved(name);
    return { to, subject: c.approvedSubject, text: [...paragraphs, link].join('\n\n'), content: { heading: c.approvedSubject, paragraphs, action: { label: c.open, url: link } } };
  },
  decided(to: string, name: string, language: ResellerLanguageValue, status: string, note: string | null): OutboundEmail {
    const c = COPY[language];
    const paragraphs = [...(status === 'REJECTED' ? c.rejected(name) : c.info(name)), ...(note ? [c.note(note)] : [])];
    return { to, subject: c.decidedSubject, text: paragraphs.join('\n\n'), content: { heading: c.decidedSubject, paragraphs } };
  },
};
