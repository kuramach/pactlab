import type { Localized } from '@pactlab/ui';
import type { notices as source } from '../en/notices';

export const notices: Localized<typeof source> = {
  demo: {
    label: 'Démo partagée',
    title: 'Démo partagée.',
    body: 'Explorez librement : chaque Pact et chaque chiffre sont synthétiques, et la démo est réinitialisée à la fin du partage. L’envoi d’invitations, la signature électronique, la facturation et la connexion à des systèmes externes sont désactivés ici.',
    blocked: 'Cette action sort de Pactlab : elle n’est pas disponible dans une démo partagée.',
  },
  email: {
    label: 'Ajoutez votre e-mail',
    ask: 'Ajoutez votre e-mail pour que Pactlab puisse vous prévenir quand un Pact a besoin de vous.',
    link: 'Ajouter votre e-mail',
  },
  brand: {
    label: 'Personnalisez votre Pactlab',
    ask: 'Ajoutez le site web de votre entreprise : Pactlab propose votre logo, vos couleurs et votre police, pour votre équipe et votre propre page de connexion. Vous vérifiez d’abord.',
    add: 'Ajouter le site web',
    skip: 'Pas maintenant',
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
