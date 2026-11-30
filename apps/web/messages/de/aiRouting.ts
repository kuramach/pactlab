import type { Localized } from '@pactlab/ui';
import type { aiRouting as source } from '../en/aiRouting';

/** KI-Routing-Diagramm (T-172c): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const aiRouting: Localized<typeof source> = {
  model: 'Modell',
  lanesLabel: 'Modelle, beste zuerst',
  legend: 'Legende',
  reset: 'Anordnung zurücksetzen',
  diagram: 'KI-Routing-Diagramm',
  claudeBehind: 'Claude hinter jeder Kette',
  notOnAllowList: 'nicht auf der Zulassungsliste',
  pactlabDefault: 'Pactlab-Standard',
  registryDefault: 'Registerkette (Standard)',
  configuredDefault: 'Konfigurierter Standard',
  help: 'Ziehen Sie die Kästen, um den Linien zu folgen. Durchgestrichene Modelle können gerade nicht arbeiten; fahren Sie für den Grund darüber.',
  editable: 'Eine Modelländerung wird sofort gespeichert; sie gilt innerhalb einer Minute.',
  readOnly: 'Nur Inhaber und Administratoren Ihrer Organisation können Modelle ändern.',
};
