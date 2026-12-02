import type { Localized } from '@pactlab/ui';
import type { notices as source } from '../en/notices';

export const notices: Localized<typeof source> = {
  demo: {
    label: 'Démo partagée',
    title: 'Démo partagée.',
    body: 'Explorez librement : chaque Pacte et chaque chiffre sont synthétiques, et la démo est réinitialisée à la fin du partage. L’envoi d’invitations, la signature électronique, la facturation et la connexion à des systèmes externes sont désactivés ici.',
    blocked: 'Cette action sort de Pactlab : elle n’est pas disponible dans une démo partagée.',
  },
  email: {
    label: 'Ajoutez votre e-mail',
    ask: 'Ajoutez votre e-mail pour que Pactlab puisse vous prévenir quand un Pacte a besoin de vous.',
    link: 'Ajouter votre e-mail',
  },
  brand: {
    label: 'Personnalisez votre Pactlab',
    ask: 'Ajoutez le site web de votre entreprise : Pactlab propose votre logo, vos couleurs et votre police, pour votre équipe et votre propre page de connexion. Vous vérifiez d’abord.',
    add: 'Ajouter le site web',
    skip: 'Pas maintenant',
  },
  livePeriod: {
    label: 'Période active terminée',
    title: 'La période active de ce pacte a pris fin le {date}.',
    body: 'Il est désormais en lecture seule : tout reste consultable et exportable, mais plus rien ne peut changer.',
  },
  newVersion: {
    label: 'Une nouvelle version de Pactlab',
    ready: 'Une nouvelle version de Pactlab est prête.',
    updated: 'Pactlab a été mis à jour pendant que cette page était ouverte : cette action n’a pas pu s’exécuter. Actualisez, puis réessayez.',
    refresh: 'Actualiser',
    note: 'Rien ne se recharge tout seul : terminez d’abord votre saisie.',
  },
  pastDue: {
    label: 'Paiement en retard',
    title: 'Votre paiement Pactlab est en retard.',
    body: 'Les pactes existants restent ouverts, mais aucun nouveau pacte ne peut démarrer avant le paiement.',
    link: 'Mettre à jour la facturation',
  },
  featureCards: {
    title: 'Nouveautés',
    titleUnread: 'Nouveautés, {count} non lues',
    position: 'Nouveautés · {index} sur {total}',
    back: 'Précédent',
    next: 'Suivant',
    dismissLabel: 'Masquer : {title}',
    dismissHint: 'Masquer. Vous la retrouverez derrière l’icône Nouveautés.',
    learnMore: 'En savoir plus',
  },
};
