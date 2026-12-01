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
  'excel-and-copilot': {
    title: 'Pactlab im Vergleich mit Excel und Copilot',
    description: 'Wie sich Pactlab von der Excel-Arbeitsmappe eines Deal-Teams mit Microsoft Copilot unterscheidet: gegen die Aussagen des Verkäufers geprüfte Evidenz, belegte Feststellungen und deterministische Bewertung.',
    intro: 'Die meisten Deal-Teams modellieren in Excel, und viele nutzen darin inzwischen Copilot. Pactlab ersetzt die Arbeitsmappe nicht. Es setzt früher an: Es liest die Evidenz, prüft die Aussagen des Verkäufers und preist akzeptierte Feststellungen in Szenarien ein, sodass die Zahlen, auf denen ein Team modelliert, vorher geprüft wurden.',
    them: 'Excel + Copilot',
    rows: [
      { topic: 'Ausgangspunkt', them: 'Zahlen werden in die Arbeitsmappe getippt oder eingefügt; Copilot in Excel arbeitet mit der Arbeitsmappe, erstellt und bearbeitet sie, erzeugt Formeln und analysiert ihre Daten.', pactlab: 'Evidenz, aus den Quellsystemen und Dokumenten gelesen; jede Zahl ist bis zu Dokument und Seite oder einem verifizierten Abruf nachvollziehbar.' },
      { topic: 'Aussagen prüfen', them: 'Das Modell nutzt die Eingaben, die es bekommt; nichts in der Arbeitsmappe prüft die Zahlen des Verkäufers gegen die Aussagen des Managements.', pactlab: 'Ein Aussagenregister erfasst jede Aussage des Managements als bestätigt, widerlegt oder ungeprüft, mit der Quelle beider Seiten.' },
      { topic: 'Die KI', them: 'Copilot erstellt Diagramme, PivotTables und Formeln und erkennt Erkenntnisse; laut Microsoft behalten Sie die Kontrolle über Änderungen. Antworten können mit Webergebnissen samt Quellenangaben untermauert werden.', pactlab: 'Die KI entwirft Feststellungen, die eine namentlich benannte prüfende Person akzeptieren muss; eine Feststellung ohne auflösbaren Beleg in der Evidenz des Deals kann nicht akzeptiert werden. ARR und Bewertung sind deterministischer Code, nie Modellausgabe.' },
      { topic: 'Fehler und Versionen', them: 'Formelfehler, defekte Verknüpfungen und Dateien wie final_v7.xlsx muss das Team selbst finden; einen Prüfpfad gibt es, soweit das Team ihn führt.', pactlab: 'Versionierte Annahmen, ein Datensatz pro Pact und ein Prüfpfad, wer was entschieden hat.' },
      { topic: 'Vertraulichkeit', them: 'Die Arbeitsmappe geht dorthin, wohin sie gemailt wird.', pactlab: 'Rollen pro Pact, mit vertraulichen Ebenen für Käufer und Verkäufer, serverseitig durchgesetzt.' },
      { topic: 'Ergebnis', them: 'Eine Zahl, ein Diagramm oder ein Modell in einer Arbeitsmappe.', pactlab: 'Feststellungen, das Aussagenregister, Bewertungsszenarien, vorgeschlagene Deal-Konditionen und eine Closing-Checkliste.' },
      { topic: 'Die ehrliche Zeile', them: 'Excel liegt schon auf dem Schreibtisch jedes Analysten und ist enorm flexibel; Copilot ist verfügbar, wo Ihr Microsoft-365-Abonnement und die Einstellungen Ihrer Organisation es enthalten, viele Firmen haben die Lizenzen also bereits.', pactlab: 'Pactlab ist ein weiteres Werkzeug, das man einführen muss. Sein Argument: Es macht die Arbeitsmappe vertrauenswürdig, statt sie zu ersetzen.' },
      { topic: 'Besser zusammen', them: 'Das Team modelliert wie bisher.', pactlab: 'Pactlab liest Tabellen als Evidenz über geführte Importe und preist akzeptierte Feststellungen in Szenarien ein, sodass das Team mit geprüften Eingaben arbeitet statt mit den von Hand eingetippten Rohbehauptungen des Verkäufers.' },
    ],
    conclusion: 'Behalten Sie Excel und Copilot zum Modellieren. Ergänzen Sie Pactlab, um festzustellen, welche Zahlen die Evidenz stützt, welche Aussagen des Verkäufers standhalten und was jede akzeptierte Feststellung mit dem Preis macht – mit einem Menschen, der jeden Schritt abzeichnet.',
    sources: [{ label: 'Microsoft: Erste Schritte mit Copilot in Excel (Englisch)' }],
  },
};
