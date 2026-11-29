import type { Localized } from '@pactlab/ui';
import type { designSystem as source } from '../en/designSystem';

/** Page du système de design (T-172d) : traduction automatique, en attente de relecture par un locuteur natif. */
export const designSystem: Localized<typeof source> = {
  home: 'Accueil',
  settings: 'Paramètres',
  title: 'Système de design',
  description: 'Composants partagés de @pactlab/ui.',
  buttons: 'Boutons',
  primary: 'Principal',
  secondary: 'Secondaire',
  outline: 'Contour',
  ghost: 'Discret',
  destructive: 'Destructif',
  disabled: 'Désactivé',
  provenance: 'Badges de provenance',
  provenanceDescription: 'Les éléments de preuve sources, les calculs, les brouillons de modèle et les décisions révisées ne se ressemblent jamais.',
  sourceEvidence: 'Élément de preuve source',
  calculation: 'Calcul déterministe',
  modelDraft: 'Brouillon de modèle',
  reviewed: 'Révisé par un humain',
  blocked: 'Bloqué',
  stepPanel: 'Panneau d’étapes',
  stepPanelDescription: 'La seule façon de parcourir des éléments pas à pas : la visite guidée et les nouveautés. Approuvé le 25/11/2026 ; voir docs/ui-patterns.md.',
  stepExample: 'Exemple de panneau d’étapes',
  stepEyebrow: 'Visite · 2 sur 9',
  stepTitle: 'Titre d’une étape',
  back: 'Retour',
  next: 'Suivant',
  stepBody: 'Ce que montre cette étape, en une ou deux phrases.',
  emptyTitle: 'État vide',
  emptyDescription: 'Utilisé quand une liste n’a aucune ligne que la personne est autorisée à voir.',
};
