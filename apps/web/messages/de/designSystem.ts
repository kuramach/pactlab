import type { Localized } from '@pactlab/ui';
import type { designSystem as source } from '../en/designSystem';

/** Designsystem-Seite (T-172d): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const designSystem: Localized<typeof source> = {
  home: 'Start',
  settings: 'Einstellungen',
  title: 'Designsystem',
  description: 'Gemeinsame Komponenten aus @pactlab/ui.',
  buttons: 'Schaltflächen',
  primary: 'Primär',
  secondary: 'Sekundär',
  outline: 'Umriss',
  ghost: 'Dezent',
  destructive: 'Zerstörend',
  disabled: 'Deaktiviert',
  provenance: 'Herkunftsabzeichen',
  provenanceDescription: 'Quellennachweis, Berechnungen, Modellentwürfe und geprüfte Entscheidungen sehen nie gleich aus.',
  sourceEvidence: 'Quellennachweis',
  calculation: 'Deterministische Berechnung',
  modelDraft: 'Modellentwurf',
  reviewed: 'Von Menschen geprüft',
  blocked: 'Blockiert',
  stepPanel: 'Schrittfeld',
  stepPanelDescription: 'Der einzige Weg, Einträge Schritt für Schritt durchzugehen: die geführte Tour und „Neu“. Freigegeben am 25.11.2026; siehe docs/ui-patterns.md.',
  stepExample: 'Beispiel für ein Schrittfeld',
  stepEyebrow: 'Tour · 2 von 9',
  stepTitle: 'Titel eines Schritts',
  back: 'Zurück',
  next: 'Weiter',
  stepBody: 'Was dieser Schritt zeigt, in ein bis zwei Sätzen.',
  emptyTitle: 'Leerer Zustand',
  emptyDescription: 'Wird verwendet, wenn eine Liste keine Zeilen hat, die die betrachtende Person sehen darf.',
};
