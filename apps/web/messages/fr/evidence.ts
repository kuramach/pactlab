import type { Localized } from '@pactlab/ui';
import type { evidence as source } from '../en/evidence';

/** Preuves et lignage d’un pacte (T-172i) : traduction automatique, en attente de relecture par un locuteur natif. */
export const evidence: Localized<typeof source> = {
  title: 'Preuves',
  intro: 'Enregistrements sources normalisés. Ouvrez-en un pour remonter jusqu’à son système source.',
  filter: {
    aria: 'Filtrer les preuves',
    type: 'Type',
    allTypes: 'Tous les types',
    visibility: 'Visibilité',
    any: 'Toutes',
    buyerOnly: 'Acquéreur uniquement',
    shared: 'Partagé avec la cible',
    recordId: 'Identifiant de l’enregistrement source',
    apply: 'Appliquer',
  },
  empty: { title: 'Aucune preuve', description: 'Aucune preuve ne correspond à ces filtres. Lancez une synchronisation depuis une connexion pour ingérer des enregistrements sources.' },
  table: { sourceRecord: 'Enregistrement source', type: 'Type', source: 'Source', observed: 'Observé', visibility: 'Visibilité', sharedShort: 'Partagé', trust: 'Confiance' },
  lineage: {
    sourceRecordCrumb: 'Enregistrement source {id}',
    sourceRecord: 'Enregistrement source',
    synthetic: 'Données de test synthétiques',
    live: 'Source réelle',
    title: 'Lignage',
    description: 'Du système source jusqu’à cet élément de preuve.',
    canonical: 'Enregistrement canonique',
    canonicalDescription: 'Champs normalisés. Les cellules sources vides sont affichées comme manquantes, jamais complétées.',
    missing: 'manquant',
    otherVersions: 'Autres versions',
    older: 'version antérieure',
    newer: 'version plus récente',
    steps: { one: '{count} étape', other: '{count} étapes' },
  },
};
