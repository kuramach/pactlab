import type { Localized } from '@pactlab/ui';
import type { appShell as source } from '../en/appShell';

/** Cadre de l’application (T-172d) : traduction automatique, en attente de relecture par un locuteur natif. */
export const appShell: Localized<typeof source> = {
  version: 'Version',
  product: 'Pactlab',
  error: {
    title: 'Un problème est survenu.',
    logged: 'Nous l’avons consigné automatiquement',
    reference: 'référence',
    keepWorking: '. Vous pouvez continuer à travailler, ou réessayer.',
    tryAgain: 'Réessayer',
    tellUs: 'Dites-nous ce que vous faisiez',
    updatedTitle: 'Pactlab a été mis à jour.',
    updatedBody: 'Cette page a été ouverte sur une version antérieure : cette action n’a pas pu s’exécuter. Rien n’a été enregistré. Actualisez, puis réessayez.',
    refresh: 'Actualiser',
  },
  helpMenu: { button: 'Aide et retours', help: 'Demander comment fonctionne Pactlab', whatsNew: 'Nouveautés', bug: 'Signaler un bug' },
  bugReporter: {
    button: 'Signaler un bogue',
    buttonLogged: 'Signaler un bogue (une erreur vient d’être consignée)',
    buttonLoggedHint: 'Une erreur a été consignée automatiquement. Cliquez pour ajouter des détails.',
    sent: 'Merci — signalement {reference} envoyé',
    follow: 'Vous pouvez suivre son statut dans Paramètres → Bogues signalés.',
    close: 'Fermer',
    titleError: 'Un problème est survenu — dites-nous-en plus',
    fields: { title: 'Titre', whatHappened: 'Ce qui s’est passé', expected: 'Ce que vous attendiez', severity: 'Gravité' },
    severity: { LOW: 'Faible', MEDIUM: 'Moyenne', HIGH: 'Élevée', BLOCKER: 'Bloquante — je ne peux pas continuer' },
    attach: 'Joindre cette capture d’écran de la page',
    screenshotAlt: 'Capture d’écran de la page qui sera jointe',
    screenshotNote: 'Uniquement la page de cette application, sans les champs de mot de passe ni les valeurs privées.',
    noScreenshot: 'Aucune capture d’écran n’a pu être prise de cette page ; le signalement indiquera quand même où vous étiez.',
    attached: 'Joint automatiquement : la page où vous êtes, le navigateur, la version de l’application et l’heure. Jamais de mots de passe ni de jetons.',
    sending: 'Envoi…',
    send: 'Envoyer le signalement',
    cancel: 'Annuler',
  },
};
