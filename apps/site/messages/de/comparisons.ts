import type { Catalog } from '../../lib/i18n/catalog';

/**
 * German comparison page (machine translation, T-171). What it says about the other product is a
 * translation of its public product page as checked in October 2026; the source link stays English.
 */
export const comparisons: Catalog['comparisons'] = {
  'valuation-software': {
    title: 'Pactlab im Vergleich mit M&A-Bewertungssoftware',
    description: 'Wie sich Pactlab von Bewertungs- und Deal-Modellierungssoftware wie MoneySoft DealSense unterscheidet: evidenzbasierte Due Diligence mit Feststellungen, die in den Preis fließen.',
    intro: 'Bewertungssoftware modelliert einen Deal aus den Abschlüssen, die Sie eingeben. Pactlab setzt früher an: Es prüft die Evidenz hinter diesen Abschlüssen, erfasst, was es findet, und überträgt die akzeptierten Feststellungen in die Bewertung. Beide beantworten unterschiedliche Fragen, und viele Teams nutzen beide.',
    them: 'MoneySoft DealSense',
    rows: [
      { topic: 'Ausgangspunkt', them: 'Historische Abschlüsse, vom Nutzer eingegeben oder aus Excel oder CSV importiert.', pactlab: 'Quelldaten: Abrechnungsexporte, Code-Repositories, Issue-Tracker, Dokumente und Branchenauszüge.' },
      { topic: 'Due-Diligence-Feststellungen', them: 'Auf der Produktseite nicht beschrieben.', pactlab: 'Entwirft Feststellungen aus der Evidenz, jede mit Beleg; eine namentlich benannte prüfende Person akzeptiert, lehnt ab oder fordert Belege an.' },
      { topic: 'Bewertung', them: 'Unternehmensbewertung, Deal-Preisgestaltung und -Strukturierung, Prognosen, ROI sowie Accretion/Dilution-Analyse.', pactlab: 'Versionierte Szenarien (ARR-Multiple, DCF und Branchenmethoden) mit akzeptierten Feststellungen, verknüpft mit der Kaufpreisbrücke.' },
      { topic: 'Code und Lieferung', them: 'Auf der Produktseite nicht beschrieben.', pactlab: 'Liest Repository-Historie und Issue-Tracker auf Verantwortlichkeiten, Lizenzen und Lieferfähigkeit; bewahrt den Quellcode nie auf.' },
      { topic: 'Vergleichstransaktionen', them: 'Optionale Anbindungen an Datenbanken wie DealStats, BIZCOMPS und RMA Annual Statement Studies.', pactlab: 'Vergleichswerte, mit ihrer Quelle erfasst, neben den evidenzbasierten Szenarien.' },
      { topic: 'Berichte', them: 'Gutachten, Pitchbooks und CIMs, Übernahmeangebote und Term Sheets.', pactlab: 'Feststellungen, das Aussagenregister, Bewertungsszenarien und vorgeschlagene Deal-Konditionen, jeweils bis zur Evidenz nachvollziehbar.' },
      { topic: 'Wo es läuft', them: 'Windows-Desktop oder ein Windows-Remotedesktop, Terminal- oder Citrix-Server.', pactlab: 'Im Browser, jeder Deal durch Row-Level Security in der Datenbank isoliert.' },
    ],
    conclusion: 'Nutzen Sie Bewertungssoftware, um einen Deal aus vereinbarten Finanzzahlen zu modellieren. Nutzen Sie Pactlab, um festzustellen, welche Finanzzahlen die Evidenz stützt, welche Risiken sie zeigt und wie diese Feststellungen den Preis verändern – mit einem Menschen, der jeden Schritt abzeichnet.',
    sources: [{ label: 'MoneySoft: Produktseite von DealSense (Englisch)' }],
  },
  'datasite': {
    title: 'Pactlab im Vergleich mit Datasite',
    description: 'Wie sich Pactlab von Datasite unterscheidet, dem virtuellen Datenraum, auf dem viele größere Deals laufen: Quelldaten direkt geprüft, Feststellungen mit Belegen und Bewertung in derselben Plattform.',
    intro: 'Datasite ist ein virtueller Datenraum: der Ort, an dem ein Deal-Team Dokumente teilt und prüft, mit KI-Unterstützung bei den Fragen. Pactlab setzt einen Schritt weiter an: Es liest die Quelldaten selbst, prüft sie, erfasst, was es findet, und überträgt die akzeptierten Feststellungen in die Bewertung und in die vorgeschlagenen Konditionen. Beide beantworten unterschiedliche Fragen, und ein Deal kann seinen Datenraum behalten und Pactlab als Urteilsebene hinzufügen.',
    them: 'Datasite',
    rows: [
      { topic: 'Ausgangspunkt', them: 'Ein Raum mit Dokumenten, die das Deal-Team hochlädt und ordnet.', pactlab: 'Quelldaten, direkt gelesen und geprüft: Abrechnungsexporte, Code-Repositories, Issue-Tracker, Dokumente und verifizierte Quellsysteme.' },
      { topic: 'Was die KI tut', them: 'Entwurf von Q&A, Dokumentennavigation, semantische Suche, Zusammenfassungen und Schwärzung im Raum; Antworten sind mit dem zugrunde liegenden Dokument verknüpft und werden vom Deal-Team geprüft, bevor sie an Bieter gehen.', pactlab: 'Feststellungen, aus der Evidenz entworfen, jede mit Beleg, von einer namentlich benannten prüfenden Person akzeptiert oder abgelehnt und in Bewertung und vorgeschlagene Deal-Konditionen übernommen.' },
      { topic: 'Bewertung', them: 'Auf den Produktseiten nicht beschrieben.', pactlab: 'Versionierte Szenarien mit akzeptierten Feststellungen, verknüpft mit der Kaufpreisbrücke.' },
      { topic: 'Verifizierung', them: 'Dokumente des Verkäufers werden wie hochgeladen übernommen; die Seiten beschreiben Prüfungen der KI-Antworten, nicht der Dokumente.', pactlab: 'Eine Vertrauensleiter: Abrufe aus dem führenden System, Triangulation über unabhängige Systeme und Forensik an der Quelle selbst.' },
      { topic: 'Seiten', them: 'Arbeitsbereiche für Verkäufer- und Käuferteams, mit im Raum festgelegten Berechtigungen.', pactlab: 'Rollen je Pact, mit einer vertraulichen Ebene für den Käufer und einer für den Verkäufer in derselben Plattform.' },
      { topic: 'Preis', them: 'Für jede Transaktion individuell angepasst und angeboten.', pactlab: 'Pro Deal, veröffentlicht.' },
      { topic: 'Größe und Nachweis', them: 'Nennt über 16.000 neue Transaktionen pro Jahr, ISO/IEC-Sicherheitszertifizierungen und eine unabhängige Prüfbescheinigung sowie ein rund um die Uhr (24/7/365) erreichbares Support-Team. Pactlab erreicht diese Bilanz nicht.', pactlab: 'Neuer und kleiner: Es hat keine Tausenden von Transaktionen begleitet und nimmt die Zertifizierungsbilanz von Datasite nicht für sich in Anspruch. Wer einen Raum mit dieser Erfolgsbilanz und menschlichem Support rund um die Uhr braucht, ist bei Datasite besser aufgehoben.' },
    ],
    conclusion: 'Nutzen Sie einen Datenraum, um Dokumente mit der Gegenseite zu teilen und den Frage-Antwort-Prozess zu führen, in einem Umfang, den Datasite bewiesen hat. Nutzen Sie Pactlab, um zu prüfen, was diese Dokumente behaupten, gemessen an den Quelldaten, um zu entscheiden, welche Feststellungen Bestand haben, und um zu sehen, wie sie den Preis verändern – mit einem Menschen, der jeden Schritt abzeichnet. Viele Teams werden beides wollen.',
    sources: [
      { label: 'Datasite: Produktseite Diligence (Englisch)' },
      { label: 'Datasite: Produktseite Acquire (Englisch)' },
      { label: 'Datasite: KI bei Datasite (Englisch)' },
      { label: 'Datasite: Über uns (Englisch)' },
      { label: 'Datasite: Assist-Support (Englisch)' },
    ],
  },
};
