import type { Localized } from '@pactlab/ui';
import type { notificationsInbox as source } from '../en/notificationsInbox';

/** Boîte de réception derrière la cloche (T-172d) : traduction automatique, en attente de relecture par un locuteur natif. */
export const notificationsInbox: Localized<typeof source> = {
  home: 'Accueil',
  title: 'Notifications',
  description: 'Ce qui a changé sur vos pactes. Les éléments « Agir maintenant » sont envoyés par e-mail aussitôt ; le reste va dans votre synthèse. Choisissez comment dans Paramètres → Notifications.',
  markAllRead: 'Tout marquer comme lu',
  show: 'Afficher',
  all: 'Toutes',
  unread: 'Non lues',
  settings: 'Paramètres de notification',
  nothingUnread: 'Rien de non lu',
  nothingYet: 'Rien pour l’instant',
  emptyDescription: 'Quand quelque chose change sur l’un de vos pactes, cela apparaît ici.',
  unreadPrefix: 'Non lue :',
  actNow: 'Agir maintenant',
  emailNotes: {
    SENT: 'Envoyé par e-mail',
    SUPPRESSED: 'Non envoyé par e-mail : votre adresse a rejeté un message ou signalé un spam ; demandez à votre administrateur',
    FAILED: 'L’e-mail n’a pas pu être remis',
    NO_ADDRESS: 'Non envoyé par e-mail : aucune adresse e-mail dans votre connexion',
  },
  markReadLabel: 'Marquer « {title} » sur {pact} comme lu',
  markRead: 'Marquer comme lu',
  openLabel: 'Ouvrir « {title} » sur {pact}',
  open: 'Ouvrir',
  pages: 'Pages des notifications',
};
