import type { Localized } from '@pactlab/ui';
import type { sign as source } from '../en/sign';

/** Signature intégrée (T-172i) : traduction automatique, en attente de relecture par un locuteur natif. */
export const sign: Localized<typeof source> = {
  reasons: {
    conflict: 'Cette enveloppe n’est plus ouverte à la signature, ou ce n’est pas encore votre tour (l’acquéreur signe en premier).',
    forbidden: 'Seul le signataire désigné pour votre côté signe cette enveloppe.',
    unavailable: 'Le service de signature est injoignable pour le moment. Rien n’est perdu : réessayez dans quelques minutes.',
  },
  notFound: { title: 'Introuvable', description: 'Ouvrez la signature depuis le pacte.' },
  failed: {
    title: 'La signature n’a pas pu s’ouvrir',
    fallback: 'Une erreur s’est produite à l’ouverture de la session de signature. Rien n’a été signé ; revenez en arrière et réessayez.',
    loi: 'Lettre d’intention',
    closing: 'Closing',
  },
  intro: 'Signez ci-dessous. Une fois terminé, vous revenez au pacte ; le document signé et son certificat y sont conservés.',
  leave: 'Quitter sans signer',
  frameTitle: 'Session de signature',
  returning: 'Retour au pacte…',
  continue: 'Continuer',
};
