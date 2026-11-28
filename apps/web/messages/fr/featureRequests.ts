import type { Localized } from '@pactlab/ui';
import type { featureRequests as source } from '../en/featureRequests';

/** Paramètres → Vos demandes de fonctionnalités (T-176). */
export const featureRequests: Localized<typeof source> = {
  breadcrumbs: { home: 'Accueil', settings: 'Paramètres' },
  title: 'Vos demandes de fonctionnalités',
  description: 'Ce que vous avez demandé dans le chat d’aide et ce que l’équipe a décidé. « Approuvée » signifie qu’une tâche existe, pas qu’il y a une date.',
  seeAll: 'Tout voir',
  empty: { title: 'Aucune demande pour l’instant', description: 'Demandez au chat d’aide quelque chose que Pactlab ne fait pas encore. Si vous le confirmez, c’est consigné ici pour l’équipe.' },
  pager: 'Pages des demandes',
  status: {
    SUBMITTED: { label: 'Envoyée', detail: 'L’équipe a votre demande et va l’examiner.' },
    IN_TRIAGE: { label: 'En cours d’examen', detail: 'L’équipe l’examine.' },
    NEEDS_INFO: { label: 'Nous avons une question', detail: 'L’équipe vous a posé une question. Votre réponse rouvre la demande.' },
    APPROVED: { label: 'Approuvée', detail: 'Une tâche existe pour elle. Ce n’est pas une date : elle sera réalisée quand elle sera planifiée.' },
    DECLINED: { label: 'Refusée', detail: 'L’équipe a décidé de ne pas la réaliser.' },
    SHIPPED: { label: 'Livrée', detail: 'Elle est réalisée et disponible.' },
  },
  askedOn: 'demandée le {date}',
  updatedOn: 'mise à jour le {date}',
  reason: 'La raison de l’équipe :',
  task: 'La tâche {task} existe pour elle.',
  whatsNew: 'La voir dans les nouveautés',
  teamAsks: 'L’équipe demande : {question}',
  answerLabel: 'Répondre à la question sur {reference}',
  send: 'Envoyer la réponse',
};
