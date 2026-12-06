import type { Localized } from '@pactlab/ui';
import type { lenses as source } from '../en/lenses';

/** Lentilles de pack (T-218) : traduction automatique, en attente de relecture native. */
export const lenses: Localized<typeof source> = {
  help: { appliesWhen: 'S’applique quand', example: 'Par exemple', evidenceAsked: 'Demande', whenOn: 'Quand elle est active', version: 'Version {version}' },
  on: 'Active',
  off: 'Inactive',
  sources: {
    PLATFORM_DEFAULT: 'Réglage par défaut de Pactlab',
    ORG_DEFAULT: 'Réglage par défaut de votre organisation',
    PACT_CREATION: 'Choisie à la création du pact',
    PACT_OVERRIDE: 'Modifiée pour ce pact',
  },
  pact: {
    title: 'Lentilles',
    description: 'Des analyses facultatives pour les formes de transaction que ce pact peut avoir. Une lentille inactive ne vérifie rien et ne demande rien ; les standards de votre organisation fixent les réglages par défaut.',
    defaultIs: 'Par défaut : {state}',
    setBy: '{name} le {date}',
    reason: 'Motif : {reason}',
    reasonLabel: 'Pourquoi la modifiez-vous ? (enregistré avec votre nom)',
    switchOn: 'Activer pour ce pact',
    switchOff: 'Désactiver pour ce pact',
    readOnly: 'Seules les personnes qui peuvent modifier le pact changent une lentille.',
    someone: 'Quelqu’un',
  },
  org: {
    title: 'Lentilles de pack',
    description: 'Les lentilles actives par défaut pour les nouveaux pacts de votre organisation, par type d’entreprise. Un pact peut encore en changer une, avec un motif.',
    adminOnly: 'Seul un propriétaire ou un administrateur de l’organisation modifie ces réglages.',
    turnOn: 'Active par défaut',
    turnOff: 'Inactive par défaut',
    empty: 'Aucun type d’entreprise n’a encore de lentille à choisir.',
  },
  wizard: {
    intro: 'Chaque lentille est un ensemble facultatif de vérifications pour une forme de transaction. Les réglages de votre organisation sont présélectionnés ; vous pouvez les changer plus tard sur la page Sources du pact.',
    keepDefaults: 'Je ne sais pas — garder les réglages par défaut',
    defaultIs: 'Par défaut : {state}',
    review: 'Lentilles',
    reviewNone: 'Aucune lentille active : seulement les vérifications de base du pack.',
  },
  run: {
    title: 'Lentilles de ce calcul',
    none: 'Aucune lentille : seulement les vérifications de base du pack.',
    before: 'Calcul antérieur à l’enregistrement des lentilles.',
  },
  ic: {
    title: 'Lentilles actives',
    description: 'Les analyses facultatives de ce pact, et pourquoi l’une diffère du standard de votre organisation.',
    none: 'Aucune active : seulement les vérifications de base du pack.',
  },
};
