import type { Localized } from '@pactlab/ui';
import type { aiRouting as source } from '../en/aiRouting';

/** Schéma de routage de l’IA (T-172c) : traduction automatique, en attente de relecture par un locuteur natif. */
export const aiRouting: Localized<typeof source> = {
  model: 'Modèle',
  lanesLabel: 'Modèles, du meilleur au suivant',
  legend: 'Légende',
  reset: 'Réinitialiser la disposition',
  diagram: 'Schéma de routage de l’IA',
  claudeBehind: 'Claude derrière chaque chaîne',
  notOnAllowList: 'absent de la liste autorisée',
  pactlabDefault: 'Par défaut de Pactlab',
  registryDefault: 'Chaîne du registre (par défaut)',
  configuredDefault: 'Par défaut configuré',
  help: 'Faites glisser les cases pour suivre les lignes. Les modèles barrés ne peuvent pas servir pour l’instant ; survolez-les pour savoir pourquoi.',
  editable: 'Un changement de modèle est enregistré aussitôt ; il s’applique en moins d’une minute.',
  readOnly: 'Seuls les propriétaires et administrateurs de votre organisation peuvent changer les modèles.',
};
