import type { Localized } from '@pactlab/ui';
import type { postClose as source } from '../en/postClose';

/** Post-closing d’un pacte (T-172i) : traduction automatique, en attente de relecture par un locuteur natif. */
export const postClose: Localized<typeof source> = {
  outcomes: {
    'ok-updated': 'Élément mis à jour.',
    invalid: 'Vérifiez les champs de l’élément et réessayez.',
    conflict: 'Quelqu’un d’autre a modifié cet élément entre-temps — rechargez et réessayez.',
    forbidden: 'Votre rôle ne peut pas modifier les éléments post-closing de ce pacte.',
  },
  refreshed: 'Registres actualisés à partir de la due diligence : {count} nouvel(s) élément(s).',
  registers: {
    ASSET: { title: 'Actifs à préserver', description: 'Ce que la due diligence a identifié comme porteur de valeur — coussins acceptés. Examinez chacun selon sa périodicité.' },
    WATCH: { title: 'Éléments à surveiller', description: 'Libérations de séquestre et délais de réclamation au titre des garanties d’indemnisation, issus des risques chiffrés acceptés.' },
    ACTION: { title: 'Actions', description: 'Remédiation chiffrée et constats encore ouverts à la clôture.' },
  },
  statuses: { OPEN: 'ouvert', DONE: 'terminé', LAPSED: 'caduc' },
  cadences: { MONTHLY: 'mensuel', QUARTERLY: 'trimestriel', ANNUAL: 'annuel' },
  item: {
    sourceFinding: 'constat d’origine →',
    owner: 'Responsable : {name}',
    notAssigned: 'non attribué',
    due: ' · échéance {date}',
    reviewed: ' · revue {cadence}',
    note: ' · « {note} »',
    update: 'Mettre à jour',
    status: 'Statut',
    open: 'Ouvert',
    done: 'Terminé',
    lapsed: 'Caduc',
    ownerLabel: 'Responsable',
    dueLabel: 'Échéance',
    review: 'Revue',
    monthly: 'Mensuelle',
    quarterly: 'Trimestrielle',
    annually: 'Annuelle',
    noteLabel: 'Note',
    save: 'Enregistrer',
  },
  title: 'Post-closing',
  intro: 'Préservez et valorisez ce qui a été acquis. Ces registres sont générés à partir de la due diligence — constats acceptés et risques chiffrés — à la clôture du pacte ; rien n’est ressaisi.',
  agreed: {
    title: 'Conditions convenues',
    description: 'Version {version}, convenue le {date} par les deux parties.',
    badge: 'Convenu v{version}',
  },
  notClosed: { title: 'Pas encore clôturé', description: 'Les registres post-closing sont générés lorsque le pacte passe à Clôturé.' },
  refresh: 'Actualiser depuis la due diligence',
  none: 'Rien ici provenant de la due diligence.',
};
