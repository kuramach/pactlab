import type { Localized } from '@pactlab/ui';
import type { marketing as source } from '../en/marketing';

/** Marketing (T-088) : traduction automatique, en attente de relecture native. */
export const marketing: Localized<typeof source> = {
  checkEmail: {
    back: 'Retour à la page',
    sent: { title: 'Consultez votre messagerie', body: 'Si l’adresse est correcte, un e-mail contenant un lien pour télécharger votre guide est en route. Ouvrez-le et confirmez avec le bouton. Le lien est valable 7 jours.' },
    closed: { title: 'Les guides ne sont pas encore disponibles', body: 'Les guides ne peuvent pas encore être demandés. Rien n’a été enregistré et aucun e-mail n’a été envoyé.' },
    retry: { title: 'L’e-mail n’a pas pu être envoyé', body: 'Un problème est survenu lors de l’envoi de votre guide. Veuillez réessayer dans quelques minutes.' },
    invalid: { title: 'Vérifiez le formulaire', body: 'L’adresse e-mail ou le guide n’a pas été reconnu. Revenez en arrière et réessayez.' },
  },
  confirm: {
    title: 'Confirmer et télécharger',
    body: 'Confirmez qu’il s’agit bien de votre adresse e-mail pour télécharger votre guide.',
    submit: 'Confirmer et télécharger',
    readyTitle: 'Votre guide est prêt',
    readyBody: 'Téléchargez-le ci-dessous. Ce lien reste valable 7 jours à compter de votre demande.',
    download: 'Télécharger le guide (PDF)',
    runAPact: 'Lancer un pacte',
    invalidTitle: 'Ce lien ne fonctionne plus',
    invalidBody: 'Il a peut-être expiré (les liens sont valables 7 jours) ou été remplacé par un plus récent. Demandez à nouveau le guide sur le site.',
  },
  unsubscribe: {
    title: 'Se désabonner des e-mails du guide',
    body: 'Arrêter la courte série d’e-mails qui accompagnait votre guide.',
    submit: 'Se désabonner',
    doneTitle: 'Vous êtes désabonné',
    doneBody: 'Plus aucun e-mail de guide ne sera envoyé à cette adresse, et nous ne la conservons plus.',
    invalidTitle: 'Ce lien n’a pas été reconnu',
    invalidBody: 'Utilisez le lien de désabonnement du dernier e-mail, ou répondez-y et nous vous retirerons manuellement.',
  },
  leads: {
    title: 'Prospects',
    captureOn: 'Demandes de guide : activées',
    captureOff: 'Demandes de guide : désactivées',
    nurtureOn: 'E-mails de suivi : activés',
    nurtureOff: 'E-mails de suivi : désactivés',
    requested: 'Demandés',
    confirmed: 'Confirmés',
    unsubscribed: 'Désabonnés',
    export: 'Exporter les prospects confirmés (CSV)',
    exportNote: 'L’export contient des adresses : il est consigné dans le journal d’audit. Importez-le dans le tableau de suivi, puis supprimez le fichier.',
    bySegment: 'Prospects par public',
    byMagnet: 'Prospects par guide',
    byStep: 'Prospects abonnés par e-mails envoyés',
    audience: 'Public',
    guide: 'Guide',
    emailsSent: 'E-mails envoyés',
    leadsColumn: 'Prospects',
    none: 'Aucun prospect confirmé pour l’instant.',
    stepOf: '{step} sur 5',
  },
};
