import type { Localized } from '@pactlab/ui';
import type { reseller as source } from '../en/reseller';

/** Portail partenaire (T-093) : traduction automatique, en attente de relecture. */
export const reseller: Localized<typeof source> = {
  title: 'Portail partenaire',
  description: 'Vos clients, commissions et versements. Vous ne voyez que des informations commerciales, jamais les opérations ou documents d’un client.',
  notReseller: { title: 'Ceci est le portail partenaire', description: 'Il est réservé aux partenaires Pactlab acceptés. Candidatez sur la page du programme partenaires.' },
  code: { title: 'Votre code et votre lien', code: 'Code', link: 'Lien de parrainage', revoked: 'Ce code est révoqué.', copy: 'Copier' },
  agreement: {
    title: 'Contrat du programme',
    accept: 'Accepter le contrat',
    accepted: 'Accepté le {date} ({locale}).',
    required: 'Acceptez le contrat pour connecter vos versements.',
    language: 'Langue',
  },
  balances: { title: 'Solde', inClearance: 'En attente', payable: 'Payable', paid: 'Versé', empty: 'Pas encore de commissions.', negative: 'Négatif : un remboursement sur une commission déjà versée est récupéré sur votre prochain versement.' },
  payouts: {
    title: 'Versements',
    connect: 'Connecter les versements avec Stripe',
    connected: 'Versements connectés.',
    pending: 'Terminez l’inscription chez Stripe pour recevoir vos versements.',
    refresh: 'Vérifier l’inscription',
    transfer: 'Virer le solde payable en {currency}',
    none: 'Pas encore de versements.',
    converted: '{amount} versé en {payout} au taux de {rate} le {date}',
    fixture: 'Mode test : Stripe Connect n’est pas activé dans cet environnement.',
    finish: 'Terminer l’inscription (mode test)',
    refused: {
      PAYOUT_BELOW_MINIMUM: 'Le solde payable est inférieur au minimum de versement.',
      PAYOUT_NOTHING_PAYABLE: 'Rien n’est encore payable.',
      PAYOUT_NO_SELF_SERVE_MINIMUM: 'Les versements dans cette devise sont convenus avec l’équipe.',
      CONNECT_NOT_READY: 'Connectez d’abord vos versements.',
      PAYOUT_IN_PROGRESS: 'Un versement est déjà en cours.',
    },
  },
  customers: { title: 'Vos clients', empty: 'Aucun client ne vous est encore attribué.', year: 'Année {year} à {rate}% jusqu’au {date}', ended: 'Commission terminée', notYet: 'Pas encore de paiement', selfDealing: 'Votre propre organisation : aucune commission', pager: 'Pages de clients' },
  statement: { title: 'Relevé {period}', customer: 'Client', charge: 'Paiement', rate: 'Taux', amount: 'Commission', state: 'État', empty: 'Aucun mouvement ce mois-ci.', kinds: { COMMISSION: 'Commission', REVERSAL: 'Annulée (remboursement)', CLAWBACK: 'Récupérée (remboursement après versement)' }, states: { ACCRUED: 'En attente', PAYABLE: 'Payable', PAID: 'Versé' } },
  registrations: { title: 'Enregistrements d’affaires', body: 'Enregistrez un prospect nommé avant son inscription ; une fois approuvé, il vous est attribué pendant la durée de l’enregistrement.', name: 'Prospect', domain: 'Son domaine e-mail', note: 'Note (facultatif)', submit: 'Enregistrer', empty: 'Pas encore d’enregistrements.', status: { PENDING: 'En attente', APPROVED: 'Approuvé jusqu’au {date}', DENIED: 'Refusé' } },
  strategic: 'Partenaire stratégique',
  done: 'C’est fait.',
  claim: { title: 'Ouvrir votre portail partenaire', body: 'Connectez-vous avec l’adresse de votre candidature, puis ouvrez votre portail.', open: 'Ouvrir mon portail', failed: 'Ce lien a déjà servi, a expiré ou a été envoyé à une autre adresse.' },
  fixture: { title: 'Stripe Connect (mode test)', body: 'Ceci remplace l’inscription chez Stripe en local et dans les tests. Aucune coordonnée bancaire n’est saisie.' },
  customerCode: { title: 'Code partenaire', body: 'Venu à Pactlab par un partenaire ? Saisissez son code avant de payer.', label: 'Code partenaire', submit: 'Appliquer le code', tagged: 'Votre organisation est venue par {partner}.', discount: 'La remise de première année est appliquée au paiement.', outcomes: { TAGGED: 'Code partenaire appliqué.', ALREADY_TAGGED: 'Votre organisation est déjà liée à un partenaire.', SELF_DEALING: 'Ce code appartient à votre propre organisation ; aucune remise ne s’applique.', NONE: 'Nous ne connaissons pas ce code.' } },
};
