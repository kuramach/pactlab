import type { Localized } from '@pactlab/ui';
import type { publicListing as source } from '../en/publicListing';

/** Page publique d’un pacte (T-172c) : traduction automatique, en attente de relecture par un locuteur natif. */
export const publicListing: Localized<typeof source> = {
  errors: {
    details: 'Renseignez votre nom, votre société, une adresse e-mail valide et la raison de votre intérêt, puis acceptez la note sous le formulaire.',
    unavailable: 'Nous n’avons pas pu envoyer l’e-mail de confirmation à l’instant ; votre demande n’a donc pas été envoyée. Réessayez dans quelques minutes.',
  },
  intents: {
    STRATEGIC: 'Une entreprise qui achète pour des raisons stratégiques',
    FINANCIAL: 'Un fonds ou un acquéreur financier',
    INDIVIDUAL: 'Un acquéreur particulier',
    ADVISER: 'Un conseil agissant pour un acquéreur',
  },
  form: {
    title: 'Demander l’accès',
    description: 'Le vendeur examine chaque demande. En cas d’accord, vous signez un NDA puis voyez les détails.',
    name: 'Votre nom',
    firm: 'Société',
    email: 'E-mail professionnel',
    intent: 'Vous êtes',
    chooseOne: 'Choisir',
    message: 'Message au vendeur (facultatif)',
    website: 'Site web',
    consent: 'J’accepte que le vendeur voie mon nom, ma société, mon e-mail et mon message pour statuer sur ma demande.',
    submit: 'Envoyer la demande',
  },
  brand: 'Pactlab',
  sent: {
    title: 'Vérifiez votre messagerie',
    description: 'Nous avons envoyé un lien pour confirmer votre adresse. Votre demande parvient au vendeur dès que vous la confirmez. Le vendeur examine chaque demande ; s’il l’approuve, vous recevez une invitation à signer le NDA et à voir davantage.',
  },
  confirm: {
    pageTitle: 'Confirmer votre demande — Pactlab',
    sentTitle: 'Demande envoyée au vendeur',
    sentDescription: 'Le vendeur examine chaque demande. S’il approuve la vôtre, vous recevez par e-mail une invitation à signer le NDA et à voir les détails.',
    invalidTitle: 'Ce lien ne fonctionne plus',
    invalidDescription: 'Il a peut-être déjà été utilisé ou a expiré (les liens durent 7 jours). Rouvrez la page du pacte pour envoyer une nouvelle demande.',
    title: 'Confirmer votre demande',
    description: 'Confirmez que c’est bien votre adresse e-mail. Votre demande part alors vers le vendeur.',
    submit: 'Confirmer ma demande',
  },
  preview: {
    pageTitle: 'Aperçu — Pactlab',
    nothing: 'Il n’y a encore rien à prévisualiser.',
    backToPage: 'Retour à la page publique',
    published: 'Aperçu — voici ce que voient les visiteurs maintenant.',
    notPublished: 'Aperçu — non publié, les visiteurs ne peuvent pas encore voir ceci.',
    backToEditing: 'Retour à la modification',
  },
  teaser: {
    label: 'Teaser du pacte',
    pictures: 'Photos et vidéo',
    morePictures: 'Autres photos',
    pictureOf: 'Photo de l’entreprise',
    video: 'Vidéo',
    from: 'À partir de {amount}',
    forSale: 'À vendre',
    confidential: 'Vente confidentielle',
    sector: 'Secteur',
    region: 'Région',
    size: 'Taille',
    asking: 'Prix demandé',
    property: 'Bien immobilier',
    source: 'Source : {sources}.',
    highlights: 'Points forts',
  },
};
