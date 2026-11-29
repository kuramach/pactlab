import type { Localized } from '@pactlab/ui';
import type { suggestions as source } from '../en/suggestions';

/** Suggestions d’un pacte (T-172i) : traduction automatique, en attente de relecture par un locuteur natif. */
export const suggestions: Localized<typeof source> = {
  outcomes: {
    'ok-approved': 'Approuvé : c’est maintenant dans le pacte.',
    'ok-rejected': 'Refusé. L’application voit votre note.',
    failed: 'Cela n’a pas pu être exécuté — la raison figure dans la suggestion ci-dessous. Rien n’a changé.',
    'already-decided': 'Quelqu’un a déjà tranché celle-ci.',
    'invalid-note': 'Gardez la note sous 2 000 caractères.',
    forbidden: 'Votre rôle ne peut pas trancher les suggestions de ce pacte.',
  },
  status: { PENDING: 'En attente de vous', FAILED: 'Non exécutée', APPROVED: 'Approuvée', REJECTED: 'Refusée', WITHDRAWN: 'Retirée' },
  levers: { PRICE_REDUCTION: 'Réduction de prix', REMEDIATION_COST: 'Coût de remédiation', ESCROW: 'Séquestre', INDEMNITY: 'Garantie d’indemnisation' },
  title: 'Suggestions des applications connectées',
  intro: 'Les applications d’IA que vous avez connectées (comme Claude) peuvent suggérer une condition sur un constat ou une demande de documents. Rien ne change dans le pacte tant que quelqu’un ici ne l’a pas approuvé, et les montants viennent toujours de Pactlab, jamais de l’application.',
  empty: {
    title: 'Rien ne vous attend',
    connectable: 'Lorsqu’une application connectée suggère quelque chose sur ce pacte, cela apparaît ici pour que vous l’approuviez ou le refusiez.',
    off: 'Les applications connectées sont désactivées pour votre organisation.',
  },
  waitingAria: 'En attente de décision',
  decided: 'Tranchées',
  pagerLabel: 'Pages de suggestions',
  summary: {
    unreadable: 'Une suggestion qui ne peut plus être lue',
    term: '{lever} pour {finding}',
    request: 'Demander à la contrepartie : {items}',
  },
  card: {
    from: 'De {client} · {when} UTC',
    termLead: 'L’approbation ajoute à vos conditions provisoires une {lever} de {amount} — le risque chiffré du constat à son point médian. {link}',
    openFinding: 'Ouvrir le constat',
    notPriced: 'Le constat n’est plus un risque chiffré accepté : cette suggestion ne peut donc qu’être refusée.',
    requestLead: 'L’approbation envoie à la contrepartie une demande pour : {items}.',
    note: 'Note : {note}',
    reasoning: 'Raisonnement de l’application : ',
    noteToApp: 'Note pour l’application (facultatif)',
    tryAgain: 'Réessayer',
    approve: 'Approuver',
    reject: 'Refuser',
  },
};
