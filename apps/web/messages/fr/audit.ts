import type { Localized } from '@pactlab/ui';
import type { audit as source } from '../en/audit';

/** Journal d’audit (T-172d) : traduction automatique, en attente de relecture par un locuteur natif. */
export const audit: Localized<typeof source> = {
  home: 'Accueil',
  title: 'Journal d’audit',
  description: 'Chaque lecture sensible, modification, approbation et refus dans votre organisation, dans une piste chaînée par hachage. Heures dans votre fuseau horaire.',
  adminsOnly: 'Administrateurs uniquement',
  adminsOnlyDescription: 'Demandez l’accès au journal d’audit à un propriétaire ou administrateur de l’organisation.',
  backHome: 'Retour à l’accueil',
  emptyTitle: 'Rien d’enregistré pour l’instant',
  emptyDescription: 'Les événements apparaissent ici au fil du travail de votre équipe.',
  columns: { when: 'Quand', who: 'Qui', what: 'Quoi', deal: 'Pacte', outcome: 'Résultat' },
  system: 'Système',
  organization: 'Organisation',
  outcomes: { SUCCEEDED: 'réussi', ALLOWED: 'autorisé', DENIED: 'refusé', FAILED: 'échoué' },
  newest: 'Plus récents',
  older: 'Plus anciens',
};
