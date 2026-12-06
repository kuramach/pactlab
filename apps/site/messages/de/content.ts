import { withPages } from '../../lib/i18n/localize';
import { modulePages } from './modules';
import { segments } from './segments';
import type { Catalog } from '../../lib/i18n/catalog';

/** German site copy (machine translation, T-171; native review: docs/runbooks/site-translations.md). */
export const content: Catalog['content'] = {
  tagline: 'Prüfen Sie den Pakt, bevor Sie ihn unterschreiben.',
  descriptor: 'Due Diligence für Käufer und Verkäufer',
  positioning:
    'Due Diligence für Käufer und Verkäufer: Pactlab prüft die Zahlen eines Verkäufers gegen seine eigenen Unterlagen, belegt jede Feststellung und macht aus dem Gefundenen Preis und Konditionen.',
  story: 'Ein Pakt ist ein Versprechen. Ein Labor ist der Ort, an dem Versprechen geprüft werden.',
  flow: [
    { title: 'Die Evidenz sammeln', body: 'Abrechnungsdaten, Repositories, Lieferdaten und Dokumente – normalisiert, gehasht und mit ihrer Quelle aufbewahrt.' },
    { title: 'Die Feststellungen entwerfen', body: 'Analysten, Scanner und Modelle entwerfen Feststellungen, die die Evidenz zitieren, auf der sie beruhen.' },
    { title: 'Ein Mensch entscheidet', body: 'Eine namentlich benannte prüfende Person akzeptiert, lehnt ab oder fordert Belege an. Nichts wird von einer Maschine akzeptiert.' },
    { title: 'Das Risiko bepreisen', body: 'Akzeptierte Risiken werden zu expliziten, versionierten Eingaben mit Preisspanne und Begründung.' },
    { title: 'Die Zahlen rechnen', body: 'Deterministische Szenarien und eine Kaufpreisbrücke, berechnet aus gespeicherten Eingaben.' },
    { title: 'Die Konditionen festlegen', body: 'Kaufpreisanpassungen, Treuhandeinbehalte und Freistellungen, jeweils verknüpft mit dem Risiko, das sie begründet hat.' },
  ],
  principles: {
    title: 'Claude unterstützt. Menschen entscheiden.',
    body: 'Pactlab nutzt Claude zum Lesen, Vergleichen und Entwerfen. Die Entscheidungen bleiben beim Deal-Team.',
    items: [
      { title: 'Menschen entscheiden', body: 'Die KI extrahiert, vergleicht und entwirft. Sie genehmigt nie eine Feststellung, setzt nie einen Preis und trifft nie eine rechtliche Einschätzung.' },
      { title: 'Deterministische Zahlen', body: 'Geld, KPIs und Szenarien stammen aus versionierten Berechnungen und Dezimalarithmetik, nicht aus Modelltext.' },
      { title: 'Belege erforderlich', body: 'Ohne auflösbaren Beleg keine akzeptierte Feststellung.' },
      { title: 'Personendaten geschützt', body: 'Standardmäßig aggregiert. HR-, Vergütungs- und Leistungsdaten erreichen nie ein Modell.' },
    ],
  },
  sources: {
    title: 'Liest die Systeme, von denen der Deal abhängt',
    body: 'Jede Quelle wird über einen Adapter mit demselben Vertrag angebunden, und jeder Datensatz behält die Verbindung zu seinem Ursprung.',
    items: [
      { title: 'Abrechnung', body: 'Rechnungspositionen, Kunden und Wechselkurse.' },
      { title: 'Code', body: 'Commit-Historie, Identitätszuordnungen und Scan-Ergebnisse.' },
      { title: 'Lieferung', body: 'Sprints und Tickets aus dem Delivery-Tracker.' },
      { title: 'Dokumente', body: 'Verträge und Datenraum-Dateien.' },
      { title: 'Management-Reporting', body: 'Die KPIs und der ARR, die der Verkäufer berichtet.' },
    ],
  },
  modelRouting: {
    eyebrow: 'KI vom Feinsten',
    title: 'Das richtige Modell für jedes Dokument. Sie müssen nie wählen.',
    body: 'Ein Datenraum besteht aus Verträgen, Mietverträgen, Abschlüssen, Scans und Diagrammen – und kein einzelnes KI-Modell ist in allem am besten. Pactlab leitet jede Aufgabe an das Frontier-Modell weiter, das sie am besten erledigt: eines für die gründliche Vertragsprüfung, ein anderes für Konsistenzprüfungen, ein weiteres für die Extraktion großer Mengen und noch eines für Dokumente, die als Bilder ankommen. Sie wählen keine Modelle, schreiben keine Prompts und sortieren keine Dokumente vor. Das übernimmt Pactlab – und jede Feststellung kommt weiterhin mit ihrem Beleg, bereit für Ihre Prüfung.',
    providers: 'Frontier-Modelle von Anthropic, OpenAI und Google – pro Aufgabe zugewiesen und ausgetauscht, wenn sich die Spitze verschiebt.',
    items: [
      { title: 'Gründliche Prüfung', body: 'Frontier-Reasoning-Modelle lesen Verträge vollständig, damit Feststellungen auf dem ganzen Dokument beruhen und nicht auf einer Zusammenfassung.' },
      { title: 'Konsistenzprüfungen', body: 'Ein eigener Durchgang prüft definierte Begriffe, Querverweise und Parteinamen über alle Verträge hinweg.' },
      { title: 'Extraktion in großem Umfang', body: 'Modelle für große Mengen entnehmen die Felder aus Mietverträgen und Finanzunterlagen, auch aus Scans und Tabellen, ohne den Preis des Spitzenmodells.' },
    ],
    howItWorks: {
      title: 'Kein Modell-Shopping',
      body: 'Die meisten Plattformen lassen Sie ein KI-Modell wählen und mit seinen Schwächen leben. Pactlab leitet jede Art von Arbeit – Prüfung, Konsistenzprüfungen, Extraktion, Bilddokumente – an das Modell weiter, das sie am besten erledigt, und leitet neu um, sobald bessere Modelle erscheinen. Ihr Arbeitsablauf ändert sich nie.',
    },
  },
  pilot: {
    title: 'Pilotprojekte an laufenden Deals, in jeder unserer Branchen',
    body: 'Wir arbeiten mit einer kleinen Zahl von Designpartnern an laufenden Deals. Wenn Sie Unternehmen in einer dieser Branchen kaufen, verkaufen oder in sie investieren, sprechen Sie mit uns.',
  },
  security: {
    eyebrow: 'Sicherheit',
    title: 'Ihre Deal-Daten bleiben Ihre.',
    intro: 'Die Daten jeder Firma sind in der Datenbank selbst abgeschottet, jede sensible Aktion wird protokolliert, und die KI entscheidet nie.',
    ladderTitle: 'Jede Zahl sagt, woher sie stammt',
    ladderBody: 'Je höher die Stufe, desto weniger musste jemand abtippen oder glauben.',
    factsTitle: 'Die Fakten',
    factsBody: 'Was heute läuft, eine Zeile je Thema. Übernehmen Sie es in Ihren Sicherheitsfragebogen.',
    columns: ['Bereich', 'Was Pactlab tut'],
    copyLabel: 'Tabelle kopieren',
    copiedLabel: 'Kopiert',
    facts: [
      { label: 'Wo es läuft', value: 'Amazon Web Services, in den Vereinigten Staaten (US East, Ohio). Der Live-Betrieb läuft in einem eigenen AWS-Konto, getrennt von jeder Testumgebung.' },
      { label: 'Verschlüsselung', value: 'Bei der Übertragung nur HTTPS. Im Ruhezustand sind Datenbank, Dokumente und Backups mit AWS-KMS-Schlüsseln verschlüsselt; Anmeldungen bei verbundenen Quellen liegen in einem separaten verschlüsselten Speicher.' },
      { label: 'Mandantentrennung', value: 'In der Datenbank durchgesetzt (PostgreSQL Row-Level Security): Jede Abfrage ist auf eine Firma und die Deals beschränkt, denen eine Person angehört. Ein Unternehmen, das übernommen wird, sieht nur, was der Käufer teilt.' },
      { label: 'Prüfpfad', value: 'Sensible Lesezugriffe, Entscheidungen und Exporte werden in einem nur anfügbaren, per Hash verketteten Protokoll erfasst.' },
      { label: 'KI-Anbieter', value: 'Claude auf Amazon Bedrock, im AWS-Konto von Pactlab. Ein anderer Anbieter wird nur genutzt, wo er aktiviert ist, zu Bedingungen, die das Training mit Ihren Inhalten oder deren Aufbewahrung untersagen.' },
      { label: 'Was die KI darf', value: 'Lesen, vergleichen und entwerfen. Sie akzeptiert nie eine Feststellung und setzt nie einen Preis: Das tut eine namentlich benannte Person, und jede Feststellung belegt die Seite oder die Zeilen, auf denen sie beruht.' },
      { label: 'Personendaten', value: 'Standardmäßig aggregiert. Namentliche Daten und Vergütungsdaten sind geschützt, und jeder Lesezugriff auf Vergütung wird protokolliert; HR-, Vergütungs- und Leistungsdaten erreichen nie ein Modell.' },
      { label: 'Anmeldung', value: 'Einmalcodes per E-Mail und Passkeys; Single Sign-on Ihres Unternehmens auf Anfrage. Sensible Aktionen verlangen eine aktuelle Anmeldung, und das Beenden einer Sitzung wirkt sofort.' },
      { label: 'Uploads', value: 'Jeder Upload wird abgesondert und auf Schadsoftware geprüft (Amazon GuardDuty), bevor ihn jemand öffnen kann.' },
      { label: 'Quellcode', value: 'Repositories werden in kurzlebigen Arbeitsbereichen gescannt, die danach gelöscht werden. Code wird nie aufbewahrt.' },
      { label: 'Backups', value: 'Automatische Datenbank-Backups, 35 Tage lang aufbewahrt.' },
      { label: 'Dienstleister', value: 'Amazon Web Services (Hosting, Speicher, E-Mail, KI), Stripe (Abrechnung) und BoldSign (Signaturen).', link: { label: 'Die vollständige Liste (Englisch)' } },
    ],
  },
  industryCore: {
    title: 'Ein Kern, jede Branche',
    body: 'Der Entscheidungskreislauf ändert sich nie: Evidenz, Feststellung, Prüfung, Annahme, Bewertung, Deal-Konditionen. Ein Branchenpaket ergänzt nur drei Dinge – die Quellen, die es liest, die Feststellungen, die diese Quellen hervorbringen können, und die Bewertungsanpassungen, die die Branche braucht. Prüfablauf, Belege, Mandantentrennung und deterministische Berechnung bleiben genau gleich.',
    parts: [
      { title: 'Evidenz-Adapter', body: 'Lesen die Systeme, die in der Branche zählen, über denselben Adapter-Vertrag.' },
      { title: 'Feststellungsarten', body: 'Die Risiken der Branche, mit Belegen entworfen und von Menschen entschieden.' },
      { title: 'Bewertungsanpassungen', body: 'Branchenparameter und Sensitivitäten, eingesteckt in dieselbe Szenario-Engine.' },
    ],
  },
  plannedNote:
    'Geplant. Branchenpakete werden erst gebaut, nachdem sich die Software-Basis bei Pilotkunden bewährt hat, in der gezeigten Reihenfolge. Ein Designpartner aus dieser Branche kann das Paket mitgestalten.',
  announcement: { text: 'Wir nehmen jetzt Designpartner für laufende Deals auf.', link: { label: 'Demo buchen' } },
  nameStory: {
    eyebrow: 'Warum Pactlab',
    title: 'Jeder große Deal beginnt als Pakt.',
    teaser:
      'In Rom wurde ein Pakt mit verschränkten rechten Händen und einer feierlichen Frage besiegelt: Versprichst du es? Zweitausend Jahre später ist der Handschlag noch immer der Moment der Wahrheit. Pactlab ist der Ort, an dem dieses Versprechen zuerst geprüft wird.',
    chapters: [
      {
        title: 'Pactum: eine Übereinkunft, die Frieden stiftet',
        body: 'Unser Wort Pakt kommt vom lateinischen pactum, von pacisci, „übereinkommen“ – derselbe Stamm wie pax, der Frieden. Für die Römer war ein Pakt der Weg, auf dem zwei Seiten aufhörten zu feilschen und sich einigten: über eine Grenze, eine Schuld, eine Ehe, eine Vereinigung von Vermögen.',
      },
      {
        title: 'Verschränkte rechte Hände: das Zeichen von Treu und Glauben',
        body: 'Die Römer besiegelten Vereinbarungen mit der dextrarum iunctio, dem Zusammenfügen der rechten Hände. Die rechte Hand gehörte Fides, der Göttin von Treu und Glauben, und verschränkte Hände erscheinen auf römischen Münzen und Denkmälern als ihr Sinnbild.',
      },
      {
        title: 'Spondesne? Spondeo. Die Frage vor dem Versprechen',
        body: 'Damit ein Versprechen band, verlangte das römische Recht einen förmlichen Wortwechsel – die stipulatio. Eine Partei fragte „Versprichst du?“, die andere antwortete „Ich verspreche“, mit denselben Worten, von Angesicht zu Angesicht. Eine bloße Abrede ohne diese Form, ein nudum pactum, begründete keinen Anspruch vor Gericht. Die Römer wussten: Ein Handschlag allein genügt nicht.',
      },
      {
        title: 'Lab: wo das Versprechen geprüft wird',
        body: 'Jede Übernahme ist ein Pakt: ein Preis, vereinbart im Vertrauen auf Versprechen über Umsatz, Technologie, Verträge und Menschen. Pactlab ist das Labor, in dem diese Versprechen an der Evidenz geprüft werden – bevor die Hände sich verschränken, und noch lange danach.',
      },
    ],
    closing: 'Pakt + Labor. Prüfen Sie den Pakt, bevor Sie ihn unterschreiben.',
  },
  founder: {
    name: 'Kumar Ramachandran',
    role: 'Gründer, Pactlab',
    title: 'Ein exzellentes Unternehmen zum richtigen Preis. Und dann behalten, wofür Sie bezahlt haben.',
    intro:
      'Ich habe meine Laufbahn am Verhandlungstisch verbracht, in der Technologie und in Immobilien: Softwareunternehmen und Plattformen, Wohnungsportfolios und Gewerbeimmobilien. Unterschiedliche Vermögenswerte, unterschiedliche Gegenparteien – und jedes Mal dieselbe Lehre.',
    dealsIntro: 'Ich habe erlebt, wie Unternehmen und Immobilien aus jedem Grund gekauft wurden, aus dem ein Käufer kauft:',
    deals: [
      { title: 'Umsatzwachstum', body: 'Umsatz, Kunden und eine Pipeline schneller kaufen, als man sie aufbauen könnte.' },
      { title: 'Neue Märkte', body: 'In eine Region oder ein Segment eintreten – über ein Unternehmen, dem man dort bereits vertraut.' },
      { title: 'Konsolidierung', body: 'Einen Wettbewerber übernehmen, um seine Kunden und seinen Platz im Markt zu gewinnen.' },
      { title: 'Volumen und Größe', body: 'Mehr Kunden über dieselbe Plattform, mehr Einheiten unter derselben Verwaltung, zu niedrigeren Kosten je Einheit.' },
    ],
    artTitle: 'Einen Deal zu bepreisen ist eine Kunst, nicht die Suche nach der niedrigsten Zahl',
    art: [
      'Kein Deal hängt allein am Preis. Jeder hält konkurrierende Konditionen in Spannung: Preis gegen Earn-out, Treuhandeinbehalt gegen Freistellung, Tempo bis zum Closing gegen Tiefe der Due Diligence, die Bindung des Verkäufers gegen den Plan des Käufers. Bewegt man eine, bewegen sich die anderen mit.',
      'Der billigste Deal ist selten der lukrativste. Ein niedriger Preis für ein Unternehmen mit fragilem Umsatz, Code ohne Verantwortliche oder einer Mieterliste, die nicht standhält, ist kein Schnäppchen; es ist ein Rabatt auf Probleme, für die Sie später bezahlen. Ein fairer Preis für einen exzellenten Vermögenswert verzinst sich.',
    ],
    principle: {
      quote: 'Es ist weit besser, ein wunderbares Unternehmen zu einem fairen Preis zu kaufen als ein faires Unternehmen zu einem wunderbaren Preis.',
      attribution: 'Warren Buffett, Brief an die Aktionäre von Berkshire Hathaway 1989, der die Lehre Charlie Munger zuschreibt',
      body: 'Mungers Disziplin ist die, für die Pactlab gebaut ist: wissen, ob das Unternehmen exzellent ist, entscheiden, was es Ihnen wert ist, und die Konditionen vereinbaren, die diesen Wert schützen.',
    },
    problemTitle: 'Was jedem dieser Deals gefehlt hat',
    problems: [
      {
        title: 'Kein Gesamtbild der Vermögenswerte',
        body: 'Der Umsatz lag in einer Tabelle, der Code oder der Zustand der Immobilie in einem technischen Memo, die Verträge in einem Datenraum und die Menschen in einer HR-Zusammenfassung. Niemand konnte die Vermögenswerte zusammen sehen, also sah niemand, wie sie voneinander abhingen.',
      },
      {
        title: 'Risiko und Rendite nie aufeinander abgestimmt',
        body: 'Feststellungen kamen als Fließtext, spät, und fanden selten ihren Weg in den Preis oder die Konditionen. Wir verhandelten auf Basis eines Modells, das nicht wusste, was die Due Diligence gefunden hatte, und konnten nicht sagen, wie viel Risiko wir für die erwartete Rendite eingingen.',
      },
      {
        title: 'Wert nach dem Closing verloren, vor allem Menschen',
        body: 'Nach dem Closing verschwand die Due Diligence in einer Schublade. Die Ingenieure, die das Produkt zusammenhielten, die Kundenverantwortlichen, die Spezialisten – das Humankapital, für das wir bezahlt hatten – gingen im ersten Jahr, und der Wert ging mit ihnen.',
      },
    ],
    visionTitle: 'Warum ich Pactlab gebaut habe',
    vision:
      'Pactlab ist eine Plattform für das ganze Leben eines Deals. Sie zeigt, ob der Vermögenswert so gut ist, wie er aussieht, bepreist jede Feststellung nach Ihrer Risikotoleranz, wägt die Konditionen gegeneinander ab, damit Sie den ganzen Deal verhandeln statt nur die Schlagzeilenzahl, und schützt nach dem Closing weiter, was Sie gekauft haben – damit der Wert, für den Sie bezahlt haben, der Wert ist, den Sie behalten.',
    phases: [
      { phase: 'Vor dem Deal', title: 'Jeden Vermögenswert sehen, risikogerecht bepreist', body: 'Umsatz, Technologie, Lieferung, Verträge und Humankapital in einer Ansicht, jede Feststellung nach Ihrer Risikotoleranz bepreist.' },
      { phase: 'Während des Deals', title: 'Den ganzen Deal auf Basis der Evidenz verhandeln', body: 'Akzeptierte Risiken fließen in die Szenarien von Sextant, die Kaufpreisbrücke, Treuhandeinbehalte und Freistellungen – jede Kondition bis zu ihrer Quelle nachvollziehbar.' },
      { phase: 'Nach der Fusion', title: 'Verfolgen und schützen, was Sie gekauft haben', body: 'Ein Hundert-Tage-Plan, verknüpft mit dem, was die Due Diligence gefunden hat, mit Schlüsselpersonen, Bindung und Integrationsrisiken im Blick, bis der Wert gesichert ist.' },
    ],
    signoff: 'Der niedrigste Preis ist selten der beste Deal. Der richtige Preis für ein exzellentes Unternehmen ist es.',
  },
  nav: [
    { label: 'Produkt' },
    { label: 'Branchen' },
    { label: 'Preise' },
    { label: 'Sicherheit' },
    { label: 'Ressourcen' },
  ],
  resources: [
    { label: 'Beispiel-Deals', detail: 'Einen synthetischen Deal öffnen und ihn von der Evidenz bis zu den Konditionen verfolgen.' },
    { label: 'Fallstudien', detail: 'Echte Deals aus öffentlichen Quellen, jede Tatsache belegt.' },
    { label: 'Leitfäden', detail: 'Checklisten für die Fragen, die Deal-Teams und Gründer stellen.' },
    { label: 'Fragen und Antworten', detail: 'Antworten für Käufer, Gründer und Berater.' },
    { label: 'Vergleiche', detail: 'Pactlab neben Bewertungssoftware sowie neben Excel und Copilot.' },
    { label: 'Konnektoren', detail: 'Evidenz direkt aus den eigenen Systemen des Verkäufers.' },
    { label: 'API', detail: 'Ihre Deals in Ihren eigenen Werkzeugen und Ihrem KI-Assistenten.' },
    { label: 'Pactlab Rinse', detail: 'Eine kostenlose Desktop-App, die Deal-Unterlagen vor dem Hochladen bereinigt.' },
  ],
  modules: withPages(modulePages, {
    revenue: { name: 'Umsatz und SaaS-Kennzahlen', summary: 'Wiederkehrender Umsatz, aus Abrechnungsdaten neu aufgebaut und mit den Angaben des Managements abgestimmt.' },
    technology: { name: 'Technologie und Code', summary: 'Commit-Historie, Verantwortlichkeiten und Lizenzrisiken, aus dem Repository gelesen statt aus dem Interview.' },
    delivery: { name: 'Lieferfähigkeit', summary: 'Sprint- und Ticket-Historie, die zeigt, ob die Roadmap geliefert wird.' },
    documents: { name: 'Dokumente und Verträge', summary: 'Vertragsbedingungen extrahiert, mit exakten Belegen auf Seitenebene.' },
    findings: { name: 'Feststellungen und Prüfung', summary: 'Ein Ort, an dem jedes Thema entworfen, belegt, bepreist und entschieden wird.' },
    valuation: {
      name: 'Sextant: Bewertung und Deal-Konditionen',
      summary: 'Sextant macht aus akzeptierten Risiken Szenarien und eine Kaufpreisbrücke, eingefroren bei der Einreichung und von einer zweiten Person genehmigt.',
    },
    close: {
      name: 'Zweiseitiges Closing',
      summary: 'Konditionen, von beiden Seiten an einem Ort vorgeschlagen, gekontert und vereinbart, über Ihr DocuSign unterzeichnet, Zahlungseingang bestätigt.',
    },
    reports: {
      name: 'Berichte',
      summary: 'Ein Überblick für die Geschäftsleitung über alle Deals und die vollständige Akte eines Deals als PDF zum Weiterleiten.',
    },
    assistant: {
      name: 'Pactlab in Ihrem KI-Assistenten',
      summary: 'Fragen Sie Claude oder einen anderen MCP-fähigen Assistenten nach Ihren Deals – mit Antworten aus Pactlab, belegt mit der Evidenz.',
    },
  }),
  segments,
  pactCards: {
    technology: { name: 'Technologieübernahme', line: 'Ein Softwareunternehmen von Anfang bis Ende prüfen: Code, Verträge, Finanzen und Bewertung.' },
    fintech: { name: 'Fintech', line: 'Zahlungsvolumen, Lizenzen und Verlustquoten an der Evidenz prüfen, bevor Sie unterschreiben.' },
    healthcare: { name: 'Gesundheitsdienstleistungen und Healthtech', line: 'Kostenträgermix, Ablehnungen und die Zulassung jedes Behandlers an der Evidenz prüfen.' },
    'telecom-media': { name: 'Telekommunikation und Medien', line: 'Abonnentenangaben, Rechtefenster und wer den Umsatz trägt, an den Exporten prüfen.' },
    'professional-services': { name: 'IT- und professionelle Dienstleistungen', line: 'Realisierung, Kunden- und Partnerkonzentration und die Absicherung der Umsatzträger prüfen.' },
    'pharma-biotech': { name: 'Pharma und Biotech', line: 'Pipeline-Angaben, Patentdaten und Lizenzzahlungen an den Dokumenten prüfen.' },
    'ecommerce-dtc': { name: 'E-Commerce und DTC', line: 'LTV auf Deckungsbeitragsbasis, Kanalumsatz und wer jedes Konto hält, an den Exporten prüfen.' },
    multifamily: { name: 'Mehrfamilienhäuser', line: 'Mieterliste und T-12 Wohnung für Wohnung mit dem Angebotsmemorandum abgleichen.' },
    'commercial-property': { name: 'Gewerbeimmobilien', line: 'Die Mieterliste gegen die Mietverträge, die Umlagen und die Auslaufklippe prüfen, bevor Sie bepreisen.' },
    hotels: { name: 'Hotels und Gastgewerbe', line: 'Franchise, PIP und die RevPAR-Angabe gegen die Verträge und den STR-Bericht prüfen.' },
    'small-clinics': { name: 'Kleine Praxen', line: 'Inhaber, Zuweiser und Mietvertrag hinter einer Praxis mit wenigen Standorten prüfen.' },
    hospitals: { name: 'Krankenhäuser', line: 'Auf Basis des kostenträgermix-bereinigten EBITDA bewerten, mit Belegung und Akkreditierung im Blick.' },
    'multifamily-syndication': { name: 'Mehrfamilienhaus-Syndizierung', line: 'Immobilie und Angebot prüfen: Renditen, Gebühren und Erfolgsbilanz.' },
    'music-rights': { name: 'Musikrechte', line: 'Einnahmen, Rechtekette und Kündigungsfenster jedes Werks nachverfolgen, bevor Sie den Katalog kaufen.' },
    'energy-generation': { name: 'Energieerzeugung und -rechte', line: 'Eigentumsrechte, Reserven und jede Umweltverbindlichkeit prüfen, bevor Sie die Anlagen kaufen.' },
    'startup-spv': { name: 'Start-up-Beteiligungs-SPV', line: 'Die Finanzierungsrunde und Ihr eigenes Vehikel prüfen, bevor Sie das Geld bündeln.' },
    'law-firm': { name: 'Anwaltskanzleien', line: 'Die Zwei-Gesellschaften-Struktur, die Realisierung und wer die Mandate bringt, prüfen.' },
    'venture-raise': { name: 'Venture Raise', line: 'Sie sind derjenige, der geprüft wird. Sehen Sie zuerst, was der Investor finden wird.' },
  },
};
