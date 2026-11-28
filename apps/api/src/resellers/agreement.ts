import { createHash } from 'node:crypto';
import type { ResellerLanguageValue } from '@pactlab/contracts';
import type { ProgramTerms } from '@pactlab/domain';

/**
 * The in-portal reseller agreement (T-093 Parts 3 and 7): the program's terms with the actual figures,
 * shown only to an approved reseller, identical in substance in every language. The wording is
 * Pactlab's summary for acceptance; counsel's full agreement replaces it when approved, as a new
 * terms version. Jurisdiction-specific terms are added only as approved versions.
 */
interface AgreementCopy {
  title: string;
  version: (v: number) => string;
  clauses: (t: ProgramTerms) => string[];
}

const years = (t: ProgramTerms, unit: (n: number) => string) => t.ratesByCustomerYear.map((rate, i) => `${unit(i + 1)}: ${rate}%`).join(', ');

const COPY: Record<ResellerLanguageValue, AgreementCopy> = {
  en: {
    title: 'Pactlab reseller agreement',
    version: (v) => `Terms version ${v}`,
    clauses: (t) => [
      `Commission is paid on revenue Pactlab actually collects from customers you bring, by customer-year from the customer's first collected payment: ${years(t, (n) => `Year ${n}`)}. After year ${t.ratesByCustomerYear.length}, no commission is paid on that customer.`,
      `A customer who signs up through you receives ${t.customerDiscount.percent}% off their charges in their first ${t.customerDiscount.months} months, priced in at checkout. Revenue is net of that discount and of refunds.`,
      `Commission accrues on collection, never on booking, and becomes payable once the payment has cleared a ${t.clearanceDays}-day refund window. A refund reverses its commission; commission already paid is recovered from your next payouts, and your balance may be negative until it is.`,
      `The first valid tag wins and lasts the customer's commission life. You never earn on your own organizations or those of your principals. Codes are not transferable. An approved deal registration tags its prospect for ${t.dealRegistrationDays} days.`,
      'Payouts go to your Stripe Connect account; Pactlab never holds your bank details or tax identifiers.',
      'If you leave, or the program ends your participation without cause, commission on customers already tagged continues to term. If it ends for cause (fraud, brand abuse), trailing commission stops.',
      'The program figures are confidential and are never published.',
    ],
  },
  de: {
    title: 'Pactlab-Wiederverkäufervereinbarung',
    version: (v) => `Bedingungen, Version ${v}`,
    clauses: (t) => [
      `Provision wird auf die Umsätze gezahlt, die Pactlab von den von Ihnen vermittelten Kunden tatsächlich vereinnahmt, je Kundenjahr ab der ersten vereinnahmten Zahlung: ${years(t, (n) => `Jahr ${n}`)}. Nach Jahr ${t.ratesByCustomerYear.length} wird für diesen Kunden keine Provision mehr gezahlt.`,
      `Ein über Sie gewonnener Kunde erhält in seinen ersten ${t.customerDiscount.months} Monaten ${t.customerDiscount.percent}% Rabatt, direkt im Checkout eingerechnet. Umsatz versteht sich nach diesem Rabatt und nach Erstattungen.`,
      `Provision entsteht bei Zahlungseingang, nie bei Buchung, und wird fällig, sobald die Zahlung eine Erstattungsfrist von ${t.clearanceDays} Tagen überstanden hat. Eine Erstattung storniert ihre Provision; bereits ausgezahlte Provision wird mit künftigen Auszahlungen verrechnet, Ihr Saldo kann bis dahin negativ sein.`,
      `Die erste gültige Zuordnung gilt für die gesamte Provisionsdauer. Für eigene Organisationen oder die Ihrer Inhaber erhalten Sie nie Provision. Codes sind nicht übertragbar. Eine genehmigte Deal-Registrierung ordnet ihren Interessenten für ${t.dealRegistrationDays} Tage zu.`,
      'Auszahlungen gehen auf Ihr Stripe-Connect-Konto; Pactlab speichert weder Bankdaten noch Steuernummern.',
      'Scheiden Sie aus oder beendet das Programm Ihre Teilnahme ohne wichtigen Grund, läuft die Provision für bereits zugeordnete Kunden bis zum Ende weiter. Bei Beendigung aus wichtigem Grund (Betrug, Markenmissbrauch) endet sie.',
      'Die Programmzahlen sind vertraulich und werden nie veröffentlicht.',
    ],
  },
  fr: {
    title: 'Contrat revendeur Pactlab',
    version: (v) => `Conditions, version ${v}`,
    clauses: (t) => [
      `La commission est versée sur le chiffre d’affaires que Pactlab encaisse réellement auprès des clients que vous apportez, par année client à compter du premier paiement encaissé : ${years(t, (n) => `Année ${n}`)}. Après l’année ${t.ratesByCustomerYear.length}, aucune commission n’est versée sur ce client.`,
      `Un client inscrit par votre intermédiaire bénéficie de ${t.customerDiscount.percent} % de remise pendant ses ${t.customerDiscount.months} premiers mois, appliquée au paiement. Le chiffre d’affaires s’entend après cette remise et après remboursements.`,
      `La commission naît à l’encaissement, jamais à la commande, et devient payable une fois le paiement sorti d’un délai de remboursement de ${t.clearanceDays} jours. Un remboursement annule sa commission ; une commission déjà versée est récupérée sur vos prochains versements, et votre solde peut être négatif d’ici là.`,
      `La première attribution valide l’emporte pour toute la durée de commission. Vous ne percevez jamais de commission sur vos propres organisations ni sur celles de vos dirigeants. Les codes ne sont pas cessibles. Un enregistrement d’affaire approuvé attribue son prospect pendant ${t.dealRegistrationDays} jours.`,
      'Les versements vont sur votre compte Stripe Connect ; Pactlab ne conserve ni coordonnées bancaires ni identifiants fiscaux.',
      'Si vous partez, ou si le programme met fin à votre participation sans motif, la commission sur les clients déjà attribués continue jusqu’à son terme. En cas de fin pour motif grave (fraude, atteinte à la marque), elle cesse.',
      'Les chiffres du programme sont confidentiels et ne sont jamais publiés.',
    ],
  },
  ja: {
    title: 'Pactlab 再販パートナー契約',
    version: (v) => `条件バージョン ${v}`,
    clauses: (t) => [
      `手数料は、あなたが紹介した顧客から Pactlab が実際に回収した収益に対し、顧客の最初の回収日から数えた顧客年ごとに支払われます：${years(t, (n) => `${n}年目`)}。${t.ratesByCustomerYear.length}年目以降、その顧客に手数料は支払われません。`,
      `あなたを通じて登録した顧客は、最初の${t.customerDiscount.months}か月間の請求が${t.customerDiscount.percent}%割引となり、決済時に反映されます。収益はこの割引と返金を差し引いた額です。`,
      `手数料は回収時に発生し（受注時ではありません）、支払いが${t.clearanceDays}日間の返金期間を経過すると支払可能になります。返金があると手数料は取り消され、支払済みの手数料は次回以降の支払いから回収されます。それまで残高がマイナスになる場合があります。`,
      `最初の有効な紐付けが手数料期間中ずっと有効です。自社や代表者の組織からは手数料は発生しません。コードは譲渡できません。承認された案件登録は、その見込み顧客を${t.dealRegistrationDays}日間紐付けます。`,
      '支払いは Stripe Connect アカウントに行われます。Pactlab は銀行口座情報や税番号を保持しません。',
      '退会、または正当な理由のない参加終了の場合、紐付け済み顧客の手数料は期間満了まで続きます。正当な理由（不正、ブランドの濫用）による終了の場合、以後の手数料は停止します。',
      'プログラムの数値は機密であり、公開されることはありません。',
    ],
  },
};

export interface AgreementDocument {
  readonly locale: ResellerLanguageValue;
  readonly version: number;
  readonly title: string;
  readonly subtitle: string;
  readonly clauses: string[];
  readonly sha256: string;
}

export function agreementFor(terms: ProgramTerms, locale: ResellerLanguageValue): AgreementDocument {
  const copy = COPY[locale];
  const clauses = copy.clauses(terms);
  const subtitle = copy.version(terms.version);
  const sha256 = createHash('sha256').update([copy.title, subtitle, ...clauses].join('\n')).digest('hex');
  return { locale, version: terms.version, title: copy.title, subtitle, clauses, sha256 };
}
