import type { Catalog } from '../../lib/i18n/catalog';

/** German case studies (machine translation, T-171; the full study since T-214l). Quotations are translated; the sources are listed in English, as published. */
export const cases: Catalog['cases'] = {
  'kroger-albertsons': {
    title: 'Warum scheiterte die Fusion Kroger–Albertsons?',
    outcome: { label: 'Vor Gericht gestoppt' },
    line: 'Kroger / Albertsons (2022–2024): am selben Tag von Bundes- und Landesgerichten gestoppt. Die Lehre: Eine Abhilfe muss die Überschneidung beantworten, und das lässt sich vor der Unterzeichnung prüfen.',
    description: 'Warum die 24,6-Mrd.-Dollar-Fusion von Kroger und Albertsons 2024 gestoppt wurde, und wie Pactlab ein Veräußerungspaket belastbar macht.',
    lesson:
      'Jeder Mangel, auf den sich die Gerichte stützten, lag in den Daten, bevor der Deal gestoppt wurde: überlappende Märkte, eine Abhilfe, kleiner als der Vertrag erlaubte, schwächere Filialen verkauft, ein Flickwerk-Paket, ein Käufer ohne Erfolgsbilanz, eine Zusage, die niemand durchsetzen konnte. Pactlab macht aus jedem eine Prüfung, die bei jedem Deal mit überlappenden Standorten läuft – ab dem Pre-Screen –, damit das nächste Team den Mangel sieht, solange es Paket, Preis oder Entscheidung noch ändern kann.',
    deal: [
      { text: 'Am 14. Oktober 2022 vereinbarte Kroger, Albertsons für rund 24,6 Milliarden US-Dollar einschließlich Nettoschulden zu übernehmen – 34,10 US-Dollar je Aktie in bar – und damit zwei der größten Supermarktbetreiber der USA zusammenzuführen.' },
      { text: 'Der Fusionsvertrag verpflichtete beide Seiten zu „angemessenen besten Bemühungen“ um die Freigabe, behandelte die Veräußerung von „mehr als 650 Filialen“ als wesentliches Veräußerungsereignis und sah eine Abbruchgebühr von 600.000.000 US-Dollar vor, die Kroger unter bestimmten Umständen zu zahlen hatte.' },
      { text: 'Im September 2023 vereinbarten die Parteien, 413 Filialen, Marken und acht Verteilzentren an C&S Wholesale Grocers zu verkaufen; am 22. April 2024 erweiterten sie das Paket auf 579 Filialen.' },
    ],
    defects: [
      {
        name: 'Überschneidung in lokalen Märkten',
        record: { text: 'Am 26. Februar 2024 klagte die FTC, unterstützt von einer parteiübergreifenden Gruppe aus neun Generalstaatsanwälten der Bundesstaaten, auf Untersagung des Deals mit dem Vorwurf, er würde den direkten Wettbewerb zwischen Supermärkten in lokalen Märkten beseitigen und die Preise erhöhen.' },
        check: 'Konzentrationsprüfung für lokale Märkte',
        phase: 'Pre-Diligence',
        how: 'Berechnet den HHI vor und nach der Fusion in jedem lokalen Markt, in dem sich die Standorte überschneiden, markiert die Märkte, die die Vermutung der Merger Guidelines von 2023 erfüllen (HHI über 1.800 mit einem Anstieg über 100 oder ein Anteil über 30 %), und benennt die Märkte, in denen die beiden Parteien die einzigen Vollsortimenter sind – bevor es eine Abhilfe gibt.',
      },
      {
        name: 'Schaden am Arbeitsmarkt',
        record: { text: 'Die FTC trug vor, Kroger und Albertsons seien die beiden größten Arbeitgeber gewerkschaftlich organisierter Lebensmittelbeschäftigter in den USA, sie konkurrierten um diese Beschäftigten, und die Fusion würde diesen Wettbewerb beseitigen und die Verhandlungsposition der Beschäftigten schwächen.' },
        check: 'Prüfung der Arbeitsmarktexposition',
        phase: 'Pre-Diligence',
        how: 'Misst die gewerkschaftliche Organisationsdichte und gemeinsame Tarifverträge in den überlappenden Märkten und behandelt Arbeit als eigenständige Schadenstheorie statt als Fußnote.',
      },
      {
        name: 'Eine zu kleine Abhilfe mit eingebautem Nachteil',
        record: { text: 'Bei der Gewährung einer einstweiligen Verfügung zugunsten der FTC am 10. Dezember 2024 stellte das Bundesgericht in Oregon „reichlich Beweise“ dafür fest, „dass die Veräußerung nicht groß genug ist, um mit dem fusionierten Unternehmen angemessen zu konkurrieren, und so strukturiert ist, dass sie C&S als Wettbewerber erheblich benachteiligt“. Das Paket umfasste 579 Filialen gegenüber der im Vertrag vorgesehenen Schwelle von 650 Filialen.' },
        check: 'Prüfungen von Spielraum und Rosinenpickerei',
        phase: 'Diligence',
        how: 'Stellt das Paket der Veräußerungsobergrenze im Fusionsvertrag gegenüber und weist den ungenutzten Spielraum in Standorten und Prozent aus; vergleicht die Leistung der veräußerten Standorte mit den Standorten, die die Parteien in denselben Märkten behalten, sodass ein auf schwächere Werte ausgerichtetes Paket als Verteilung sichtbar wird, nicht als Eindruck.',
      },
      {
        name: 'Ein Flickwerk, kein Geschäft',
        record: { text: 'Die FTC beschrieb den Vorschlag als ein zusammengewürfeltes „Sammelsurium“ von Filialen, Marken und anderen Vermögenswerten, betrieben von einem Unternehmen mit begrenzter Erfahrung im Betrieb von Supermärkten.' },
        check: 'Kohärenzwert des Pakets',
        phase: 'Diligence',
        how: 'Bewertet, ob ein Paket als eigenständiges Geschäft bestehen kann – gemeinsame Logistik, Systeme, Marken und regionale Bündelung –, mit allen Eingaben sichtbar, sodass ein Team genau sieht, was es ändern muss, um den Wert zu verbessern.',
      },
      {
        name: 'Ein Abhilfekäufer ohne operative Erfolgsbilanz',
        record: { text: 'C&S, vor allem ein Lebensmittelgroßhändler, betrieb zum Zeitpunkt der Klage 23 Supermärkte. Ein Jahrzehnt zuvor hatte Haggen – eine Kette mit 18 Filialen – 146 bei der Fusion von Albertsons und Safeway veräußerte Filialen gekauft und 2015 Insolvenz angemeldet.' },
        check: 'Tragfähigkeit des Abhilfekäufers',
        phase: 'Diligence',
        how: 'Beurteilt den Käufer der Veräußerung wie jede Gegenpartei: seine Erfolgsbilanz mit diesem Geschäft in dieser Größe, und Hinweise auf Präzedenzfälle, in denen eine frühere Abhilfe mit denselben Parteien oder derselben Art von Käufer scheiterte.',
      },
      {
        name: 'Eine Zusage ohne Gewicht',
        record: { text: 'Kroger sagte zu, 1 Milliarde US-Dollar in niedrigere Preise zu investieren; das Bundesgericht befand, „das Versprechen einer Preisinvestition ist rechtlich nicht bindend, und das Gericht muss einem unverbindlichen, während dieses Verfahrens gegebenen Versprechen nur begrenztes Gewicht beimessen“.' },
        check: 'Bewertung der Qualität von Zusagen',
        phase: 'Diligence',
        how: 'Bewertet jede gegenüber Aufsichtsbehörden oder Gegenparteien gemachte Zusage nach Messbarkeit, Durchsetzbarkeit und Laufzeit; eine Zusage ohne all das wird als nicht überprüfbar markiert und aus jeder Argumentation gegenüber Aufsichtsbehörden herausgehalten.',
      },
      {
        name: 'Zweimal an einem Tag gestoppt',
        record: { text: 'Am 10. Dezember 2024 untersagte das Bundesgericht in Oregon die Fusion vorläufig, und am selben Tag untersagte Richter Marshall Ferguson vom King County Superior Court sie dauerhaft nach dem Recht des Bundesstaates Washington. Kroger und Albertsons gaben den Deal auf; Kroger kündigte den Vertrag mit C&S.' },
        check: 'Tracker für Covenants und Transaktionssicherheit',
        phase: 'Diligence',
        how: 'Führt die Sicherheitsbedingungen des Vertrags als Registerposten – Bemühungsstandard, Veräußerungsobergrenze, Enddatum, wer welche Gebühr zahlt –, mit dem Alter des Deals und dem Countdown bis zum Long-Stop-Datum stets sichtbar, und überführt das Risiko der Abbruchgebühr und die erwarteten Abhilfekosten als bepreiste Positionen, die eine prüfende Person bestätigt, in die Bewertungsbrücke.',
      },
    ],
    standing: {
      asOf: '28. Oktober 2026',
      facts: [
        { text: 'Albertsons verklagte Kroger vor dem Delaware Court of Chancery mit dem Vorwurf, Kroger habe den Fusionsvertrag verletzt – einschließlich seiner Bemühungspflichten –, und verlangt mehr als 9,3 Milliarden US-Dollar einschließlich der Abbruchgebühr von 600 Millionen US-Dollar. Kroger bestreitet die Ansprüche und erklärt, keine Abbruchgebühr zu schulden, weil Albertsons seine eigenen Pflichten nicht erfüllt habe.' },
        { text: 'Ein Verfahren ohne Jury vor dem Court of Chancery begann am 19. Oktober 2026. Zum Datum dieser Seite war kein Urteil ergangen; es handelt sich weiterhin um Vorwürfe.' },
      ],
    },
    dataset: { name: 'Fall 1: Meridian / Harvest Lane (synthetisch)' },
  },
};
