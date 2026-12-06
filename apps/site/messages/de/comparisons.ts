import type { Catalog } from '../../lib/i18n/catalog';

/**
 * German comparison page (machine translation, T-171). What it says about the other product is a
 * translation of its public product page as checked in October 2026; the source link stays English.
 */
export const comparisons: Catalog['comparisons'] = {
  'valuation-software': {
    title: 'Pactlab im Vergleich mit M&A-Bewertungssoftware',
    description: 'Wie sich Pactlab von Bewertungssoftware wie MoneySoft DealSense unterscheidet: evidenzbasierte Prüfung, deren Feststellungen in den Preis fließen.',
    intro: 'Bewertungssoftware modelliert einen Deal aus den Abschlüssen, die Sie eingeben. Pactlab setzt früher an: Es prüft die Evidenz hinter diesen Abschlüssen, erfasst, was es findet, und überträgt die akzeptierten Feststellungen in die Bewertung. Beide beantworten unterschiedliche Fragen, und viele Teams nutzen beide.',
    them: 'MoneySoft DealSense',
    rows: [
      { topic: 'Ausgangspunkt', them: 'Historische Abschlüsse, vom Nutzer eingegeben oder aus Excel oder CSV importiert.', pactlab: 'Quelldaten: Abrechnungsexporte, Code-Repositories, Issue-Tracker, Dokumente und Branchenauszüge.' },
      { topic: 'Due-Diligence-Feststellungen', them: 'Auf der Produktseite nicht beschrieben.', pactlab: 'Entwirft Feststellungen aus der Evidenz, jede mit Beleg; eine namentlich benannte prüfende Person akzeptiert, lehnt ab oder fordert Belege an.' },
      { topic: 'Bewertung', them: 'Unternehmensbewertung, Deal-Preisgestaltung und -Strukturierung, Prognosen, ROI sowie Accretion/Dilution-Analyse.', pactlab: 'Versionierte Szenarien (ARR-Multiple, DCF und Branchenmethoden) mit akzeptierten Feststellungen, verknüpft mit der Kaufpreisbrücke.' },
      { topic: 'Code und Lieferung', them: 'Auf der Produktseite nicht beschrieben.', pactlab: 'Liest Repository-Historie und Issue-Tracker auf Verantwortlichkeiten, Lizenzen und Lieferfähigkeit; bewahrt den Quellcode nie auf.' },
      { topic: 'Vergleichstransaktionen', them: 'Optionale Anbindungen an Datenbanken wie DealStats, BIZCOMPS und RMA Annual Statement Studies.', pactlab: 'Vergleichswerte, mit ihrer Quelle erfasst, neben den evidenzbasierten Szenarien.' },
      { topic: 'Berichte', them: 'Gutachten, Pitchbooks und CIMs, Übernahmeangebote und Term Sheets.', pactlab: 'Feststellungen, das Aussagenregister, Bewertungsszenarien und vorgeschlagene Deal-Konditionen, jeweils bis zur Evidenz nachvollziehbar.' },
      { topic: 'Wählbare Prüfungen', them: 'Auf der Produktseite nicht beschrieben.', pactlab: 'Linsen: Sie wählen bei der Erstellung des Pakts die Prüfungen, die zur Form des Deals passen; eine ausgeschaltete Linse fordert nichts an.' },
      { topic: 'Wo es läuft', them: 'Windows-Desktop oder ein Windows-Remotedesktop, Terminal- oder Citrix-Server.', pactlab: 'Im Browser, jeder Deal durch Row-Level Security in der Datenbank isoliert.' },
    ],
    conclusion: 'Nutzen Sie Bewertungssoftware, um einen Deal aus vereinbarten Finanzzahlen zu modellieren. Nutzen Sie Pactlab, um festzustellen, welche Finanzzahlen die Evidenz stützt, welche Risiken sie zeigt und wie diese Feststellungen den Preis verändern – mit einem Menschen, der jeden Schritt abzeichnet.',
    sources: [{ label: 'MoneySoft: Produktseite von DealSense (Englisch)' }],
  },
  'datasite': {
    title: 'Pactlab im Vergleich mit Datasite',
    description: 'Pactlab im Vergleich mit Datasite, dem Datenraum vieler größerer Deals: Quelldaten direkt geprüft, belegte Feststellungen, Bewertung in einer Plattform.',
    intro: 'Datasite ist ein virtueller Datenraum: der Ort, an dem ein Deal-Team Dokumente teilt und prüft, mit KI-Unterstützung bei den Fragen. Pactlab setzt einen Schritt weiter an: Es liest die Quelldaten selbst, prüft sie, erfasst, was es findet, und überträgt die akzeptierten Feststellungen in die Bewertung und in die vorgeschlagenen Konditionen. Beide beantworten unterschiedliche Fragen, und ein Deal kann seinen Datenraum behalten und Pactlab als Urteilsebene hinzufügen.',
    them: 'Datasite',
    rows: [
      { topic: 'Ausgangspunkt', them: 'Ein Raum mit Dokumenten, die das Deal-Team hochlädt und ordnet.', pactlab: 'Quelldaten, direkt gelesen und geprüft: Abrechnungsexporte, Code-Repositories, Issue-Tracker, Dokumente und verifizierte Quellsysteme.' },
      { topic: 'Was die KI tut', them: 'Entwurf von Q&A, Dokumentennavigation, semantische Suche, Zusammenfassungen und Schwärzung im Raum; Antworten sind mit dem zugrunde liegenden Dokument verknüpft und werden vom Deal-Team geprüft, bevor sie an Bieter gehen.', pactlab: 'Feststellungen, aus der Evidenz entworfen, jede mit Beleg, von einer namentlich benannten prüfenden Person akzeptiert oder abgelehnt und in Bewertung und vorgeschlagene Deal-Konditionen übernommen.' },
      { topic: 'Bewertung', them: 'Auf den Produktseiten nicht beschrieben.', pactlab: 'Versionierte Szenarien mit akzeptierten Feststellungen, verknüpft mit der Kaufpreisbrücke.' },
      { topic: 'Verifizierung', them: 'Dokumente des Verkäufers werden wie hochgeladen übernommen; die Seiten beschreiben Prüfungen der KI-Antworten, nicht der Dokumente.', pactlab: 'Eine Vertrauensleiter: Abrufe aus dem führenden System, Triangulation über unabhängige Systeme und Forensik an der Quelle selbst.' },
      { topic: 'Seiten', them: 'Arbeitsbereiche für Verkäufer- und Käuferteams, mit im Raum festgelegten Berechtigungen.', pactlab: 'Rollen je Deal, mit einer vertraulichen Ebene für den Käufer und einer für den Verkäufer in derselben Plattform.' },
      { topic: 'Preis', them: 'Für jede Transaktion individuell angepasst und angeboten.', pactlab: 'Pro Deal, veröffentlicht.' },
      { topic: 'Wählbare Prüfungen', them: 'Auf den Produktseiten nicht beschrieben.', pactlab: 'Linsen: Sie wählen bei der Erstellung des Pakts die Prüfungen, die zur Form des Deals passen; eine ausgeschaltete Linse fordert nichts an.' },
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
  'excel-and-copilot': {
    title: 'Pactlab im Vergleich mit Excel und Copilot',
    description: 'Wie sich Pactlab von Excel mit Microsoft Copilot unterscheidet: geprüfte Evidenz, belegte Feststellungen und eine deterministische Bewertung.',
    intro: 'Die meisten Deal-Teams modellieren in Excel, und viele nutzen darin inzwischen Copilot. Pactlab ersetzt die Arbeitsmappe nicht. Es setzt früher an: Es liest die Evidenz, prüft die Aussagen des Verkäufers und preist akzeptierte Feststellungen in Szenarien ein, sodass die Zahlen, auf denen ein Team modelliert, vorher geprüft wurden.',
    them: 'Excel + Copilot',
    rows: [
      { topic: 'Ausgangspunkt', them: 'Zahlen werden in die Arbeitsmappe getippt oder eingefügt; Copilot in Excel arbeitet mit der Arbeitsmappe, erstellt und bearbeitet sie, erzeugt Formeln und analysiert ihre Daten.', pactlab: 'Evidenz, aus den Quellsystemen und Dokumenten gelesen; jede Zahl ist bis zu Dokument und Seite oder einem verifizierten Abruf nachvollziehbar.' },
      { topic: 'Aussagen prüfen', them: 'Das Modell nutzt die Eingaben, die es bekommt; nichts in der Arbeitsmappe prüft die Zahlen des Verkäufers gegen die Aussagen des Managements.', pactlab: 'Ein Aussagenregister erfasst jede Aussage des Managements als bestätigt, widerlegt oder ungeprüft, mit der Quelle beider Seiten.' },
      { topic: 'Die KI', them: 'Copilot erstellt Diagramme, PivotTables und Formeln und erkennt Erkenntnisse; laut Microsoft behalten Sie die Kontrolle über Änderungen. Antworten können mit Webergebnissen samt Quellenangaben untermauert werden.', pactlab: 'Die KI entwirft Feststellungen, die eine namentlich benannte prüfende Person akzeptieren muss; eine Feststellung ohne auflösbaren Beleg in der Evidenz des Deals kann nicht akzeptiert werden. ARR und Bewertung sind deterministischer Code, nie Modellausgabe.' },
      { topic: 'Fehler und Versionen', them: 'Formelfehler, defekte Verknüpfungen und Dateien wie final_v7.xlsx muss das Team selbst finden; einen Prüfpfad gibt es, soweit das Team ihn führt.', pactlab: 'Versionierte Annahmen, ein Datensatz pro Deal und ein Prüfpfad, wer was entschieden hat.' },
      { topic: 'Vertraulichkeit', them: 'Die Arbeitsmappe geht dorthin, wohin sie gemailt wird.', pactlab: 'Rollen pro Deal, mit vertraulichen Ebenen für Käufer und Verkäufer, serverseitig durchgesetzt.' },
      { topic: 'Ergebnis', them: 'Eine Zahl, ein Diagramm oder ein Modell in einer Arbeitsmappe.', pactlab: 'Feststellungen, das Aussagenregister, Bewertungsszenarien, vorgeschlagene Deal-Konditionen und eine Closing-Checkliste.' },
      { topic: 'Wählbare Prüfungen', them: 'Das Team entscheidet Deal für Deal, welche Prüfungen es in die Arbeitsmappe baut.', pactlab: 'Linsen: Sie wählen bei der Erstellung des Pakts die Prüfungen, die zur Form des Deals passen; eine ausgeschaltete Linse fordert nichts an.' },
      { topic: 'Die ehrliche Zeile', them: 'Excel liegt schon auf dem Schreibtisch jedes Analysten und ist enorm flexibel; Copilot ist verfügbar, wo Ihr Microsoft-365-Abonnement und die Einstellungen Ihrer Organisation es enthalten, viele Firmen haben die Lizenzen also bereits.', pactlab: 'Pactlab ist ein weiteres Werkzeug, das man einführen muss. Sein Argument: Es macht die Arbeitsmappe vertrauenswürdig, statt sie zu ersetzen.' },
      { topic: 'Besser zusammen', them: 'Das Team modelliert wie bisher.', pactlab: 'Pactlab liest Tabellen als Evidenz über geführte Importe und preist akzeptierte Feststellungen in Szenarien ein, sodass das Team mit geprüften Eingaben arbeitet statt mit den von Hand eingetippten Rohbehauptungen des Verkäufers.' },
    ],
    conclusion: 'Behalten Sie Excel und Copilot zum Modellieren. Ergänzen Sie Pactlab, um festzustellen, welche Zahlen die Evidenz stützt, welche Aussagen des Verkäufers standhalten und was jede akzeptierte Feststellung mit dem Preis macht – mit einem Menschen, der jeden Schritt abzeichnet.',
    sources: [{ label: 'Microsoft: Erste Schritte mit Copilot in Excel (Englisch)' }],
  },
};
