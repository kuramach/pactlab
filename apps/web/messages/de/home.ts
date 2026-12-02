import type { Localized } from '@pactlab/ui';
import type { home as source } from '../en/home';

export const home: Localized<typeof source> = {
  outcomes: {
    'ok-stage': 'Pipeline-Phase aktualisiert.',
    'stage-forbidden': 'Mit Ihrer Rolle können Sie diesen Pact nicht in der Pipeline weiterbewegen.',
    'stage-error': 'Die Phase konnte nicht geändert werden. Versuchen Sie es erneut.',
  },
  financing: { bidders: 'Finanzierung der Bieter', buyer: 'Finanzierung des Käufers', open: 'Öffnen' },
  asking: {
    asking: 'Angebotspreis',
    sextant: 'Bewertung',
    afterRisks: 'nach angenommenen Risiken · {scenario}',
    runScenario: 'Berechnen Sie ein Bewertungsszenario, um diesen Preis zu prüfen.',
    none: 'Noch kein Angebotspreis. Erfassen Sie den Preis des Verkäufers, um ihn in der Bewertung (Sextant) zu prüfen.',
    openValuation: 'Bewertung öffnen',
  },
  stats: {
    connected: 'Verbundene Quellen',
    connectedValue: '{connected} von {planned}',
    evidence: 'Nachweisdatensätze',
    evidenceHint: 'Jeder Datensatz lässt sich bis zu seiner Quelle zurückverfolgen',
    attention: 'Quellen mit Handlungsbedarf',
    failed: 'Letzte Synchronisierung fehlgeschlagen',
    healthy: 'Alle Synchronisierungen in Ordnung',
  },
  chart: {
    title: 'Angebotspreis im Vergleich zur Bewertung',
    subtitle: 'vor und nach angenommenen bepreisten Risiken',
    subtitleScenario: '{scenario} · vor und nach angenommenen bepreisten Risiken',
    label: 'Angebotspreis im Vergleich zur Bewertung vor und nach Risiken',
    categories: { asking: 'Angebotspreis', before: 'Bewertung vor Risiken', after: 'Bewertung nach Risiken' },
    series: 'Wert',
    runScenario: 'Berechnen Sie ein Bewertungsszenario, um es mit dem Angebotspreis zu vergleichen.',
    recordAsking: 'Erfassen Sie den Angebotspreis, um ihn mit der Bewertung zu vergleichen.',
  },
  collection: {
    title: 'Erhebung der Nachweise',
    donut: 'Verbundene und noch zu verbindende Quellen',
    connected: 'Verbunden',
    toConnect: 'Zu verbinden',
    notConnected: 'Nicht verbunden',
    description: 'Die Quellen, die dieser Pact benötigt. Verbinden Sie jede über ihre API oder laden Sie Abrechnungsexporte hoch.',
    openSources: 'Quellen öffnen',
    none: 'Noch keine Quellen geplant.',
  },
  parties: {
    title: 'Parteien',
    buyer: 'Käufer',
    seller: 'Verkäufer',
    public: 'Börsennotiert',
    publicOn: 'Börsennotiert · {exchange}',
    private: 'Privat',
    legacy: 'Dieser Pact wurde angelegt, bevor Pacts Käufer und Verkäufer erfasst haben.',
  },
  diligence: {
    title: 'Due Diligence',
    finances: { title: 'Finanzen', body: 'ARR, Kundenbindung und Abstimmung anhand der Abrechnungsnachweise.' },
    findings: { title: 'Befunde', body: 'Technologiebefunde, die auf Prüfung warten.' },
    valuation: { title: 'Bewertung', body: 'Szenarien, die Preisüberleitung und der Angebotspreis.' },
    documents: { title: 'Dokumente', body: 'Verträge und Unterlagen mit genauen Fundstellen.' },
  },
};
