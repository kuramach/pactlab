import { withPages } from '../../lib/i18n/localize';
import { modulePages } from './modules';
import { segments } from './segments';
import type { Catalog } from '../../lib/i18n/catalog';

/** French site copy (machine translation, T-171; native review: docs/runbooks/site-translations.md). */
export const content: Catalog['content'] = {
  tagline: 'Testez le pacte avant de le signer.',
  descriptor: 'La due diligence pour les acheteurs et les vendeurs',
  positioning:
    'La due diligence pour les acheteurs et les vendeurs : Pactlab vérifie les chiffres d’un vendeur au regard de ses propres registres, cite chaque constat et transforme ce qu’il trouve en prix et en conditions.',
  story: 'Un pacte est une promesse. Un laboratoire est l’endroit où l’on met les promesses à l’épreuve.',
  flow: [
    { title: 'Collecter les preuves', body: 'Données de facturation, dépôts de code, données de livraison et documents, normalisés, hachés et conservés avec leur source.' },
    { title: 'Rédiger les constats', body: 'Analystes, scanners et modèles rédigent des constats qui citent les preuves sur lesquelles ils reposent.' },
    { title: 'Une personne décide', body: 'Un réviseur désigné accepte, rejette ou demande des justificatifs. Rien n’est accepté par une machine.' },
    { title: 'Chiffrer le risque', body: 'Les risques acceptés deviennent des paramètres explicites et versionnés, avec une fourchette de prix et une justification.' },
    { title: 'Faire tourner les chiffres', body: 'Des scénarios déterministes et un pont de prix d’acquisition, calculés à partir de paramètres enregistrés.' },
    { title: 'Fixer les conditions', body: 'Ajustements de prix, séquestres et garanties d’indemnisation, chacun lié au risque qui l’a justifié.' },
  ],
  principles: {
    title: 'Claude assiste. Les personnes décident.',
    body: 'Pactlab utilise Claude pour lire, comparer et rédiger. Les décisions restent à l’équipe de deal.',
    items: [
      { title: 'Les personnes décident', body: 'L’IA extrait, compare et rédige. Elle n’approuve jamais un constat, ne fixe jamais un prix et ne tranche jamais une question juridique.' },
      { title: 'Des chiffres déterministes', body: 'L’argent, les KPI et les scénarios proviennent de calculs versionnés et d’une arithmétique décimale, pas de la prose d’un modèle.' },
      { title: 'Citations obligatoires', body: 'Sans citation résolue, pas de constat accepté.' },
      { title: 'Données personnelles protégées', body: 'Agrégées par défaut. Les données RH, de rémunération et de performance n’atteignent jamais un modèle.' },
    ],
  },
  sources: {
    title: 'Lit les systèmes dont dépend le deal',
    body: 'Chaque source se connecte via un adaptateur au même contrat, et chaque enregistrement garde son lien avec son origine.',
    items: [
      { title: 'Facturation', body: 'Lignes de facture, clients et taux de change.' },
      { title: 'Code', body: 'Historique des commits, correspondances d’identités et résultats d’analyse.' },
      { title: 'Livraison', body: 'Sprints et tickets de l’outil de suivi.' },
      { title: 'Documents', body: 'Contrats et fichiers de la data room.' },
      { title: 'Reporting de la direction', body: 'Les KPI et l’ARR déclarés par le vendeur.' },
    ],
  },
  modelRouting: {
    eyebrow: 'Le meilleur de l’IA',
    title: 'Le bon modèle pour chaque document. Vous n’avez jamais à choisir.',
    body: 'Une data room, ce sont des contrats, des baux, des états financiers, des scans et des graphiques, et aucun modèle d’IA n’excelle dans tout. Pactlab confie chaque tâche au modèle de pointe qui la fait le mieux : un pour la revue approfondie des contrats, un autre pour les contrôles de cohérence, un autre pour l’extraction en volume, un autre encore pour les documents qui arrivent sous forme d’images. Vous ne choisissez pas de modèles, n’écrivez pas de prompts et ne triez pas les documents. Pactlab s’en charge, et chaque constat arrive toujours avec sa citation, prêt pour votre revue.',
    providers: 'Des modèles de pointe d’Anthropic, d’OpenAI et de Google, attribués tâche par tâche et remplacés à mesure que l’état de l’art progresse.',
    items: [
      { title: 'Revue approfondie', body: 'Des modèles de raisonnement de pointe lisent les contrats de bout en bout, afin que les constats reposent sur le document entier et non sur un résumé.' },
      { title: 'Contrôles de cohérence', body: 'Une passe dédiée vérifie les termes définis, les renvois et les noms des parties dans tous les contrats.' },
      { title: 'Extraction à grande échelle', body: 'Des modèles à haut débit extraient les champs des baux et des documents financiers, y compris des scans et des tableaux, sans le prix du modèle phare.' },
    ],
    howItWorks: {
      title: 'Pas de choix de modèle à faire',
      body: 'La plupart des plateformes vous font choisir un modèle d’IA et vivre avec ses faiblesses. Pactlab confie chaque type de travail (revue, contrôles de cohérence, extraction, documents image) au modèle qui le fait le mieux, et réaffecte les tâches dès que de meilleurs modèles apparaissent. Votre façon de travailler ne change jamais.',
    },
  },
  pilot: {
    title: 'Des pilotes sur des deals en cours, dans tous nos secteurs',
    body: 'Nous travaillons avec un petit nombre de partenaires de conception sur des deals en cours. Si vous achetez, vendez ou financez des entreprises de l’un de ces secteurs, contactez-nous.',
  },
  security: {
    eyebrow: 'Sécurité',
    title: 'Vos données de deal restent les vôtres.',
    intro: 'Les données de chaque entreprise sont cloisonnées dans la base elle-même, chaque action sensible est enregistrée et l’IA ne décide jamais.',
    ladderTitle: 'Chaque chiffre dit d’où il vient',
    ladderBody: 'Plus le niveau est élevé, moins il a fallu saisir ou croire sur parole.',
    factsTitle: 'Les faits',
    factsBody: 'Ce qui fonctionne aujourd’hui, une ligne par sujet. Reprenez-le dans votre questionnaire de sécurité.',
    columns: ['Domaine', 'Ce que fait Pactlab'],
    copyLabel: 'Copier le tableau',
    copiedLabel: 'Copié',
    facts: [
      { label: 'Où il tourne', value: 'Amazon Web Services, aux États-Unis (US East, Ohio). La production tourne dans son propre compte AWS, à part de tout environnement de test.' },
      { label: 'Chiffrement', value: 'HTTPS uniquement en transit. Au repos, la base de données, les documents et les sauvegardes sont chiffrés avec des clés AWS KMS ; les connexions aux sources reliées sont conservées dans un coffre chiffré distinct.' },
      { label: 'Isolation des clients', value: 'Appliquée dans la base de données (sécurité au niveau des lignes de PostgreSQL) : chaque requête est limitée à une entreprise et aux deals dont une personne fait partie. Une société en cours d’acquisition ne voit que ce que l’acheteur partage.' },
      { label: 'Piste d’audit', value: 'Les lectures sensibles, les décisions et les exports sont enregistrés dans un journal en ajout seul, chaîné par empreintes.' },
      { label: 'Fournisseurs d’IA', value: 'Claude sur Amazon Bedrock, dans le compte AWS de Pactlab. Un autre fournisseur n’est utilisé que là où il est activé, à des conditions qui interdisent d’entraîner un modèle sur vos contenus ou de les conserver.' },
      { label: 'Ce que l’IA peut faire', value: 'Lire, comparer et rédiger. Elle n’accepte jamais un constat et ne fixe jamais un prix : une personne nommée le fait, et chaque constat cite la page ou les lignes sur lesquelles il repose.' },
      { label: 'Données personnelles', value: 'Agrégées par défaut. Les données nominatives et de rémunération sont protégées, et chaque lecture de la rémunération est enregistrée ; les données RH, de rémunération et de performance n’atteignent jamais un modèle.' },
      { label: 'Connexion', value: 'Codes à usage unique par e-mail et clés d’accès (passkeys) ; authentification unique de votre entreprise sur demande. Les actions sensibles demandent une connexion récente, et la fin d’une session prend effet aussitôt.' },
      { label: 'Téléversements', value: 'Chaque fichier téléversé est mis à part et analysé contre les logiciels malveillants (Amazon GuardDuty) avant que quiconque puisse l’ouvrir.' },
      { label: 'Code source', value: 'Les dépôts sont analysés dans des espaces de travail éphémères, détruits ensuite. Le code n’est jamais conservé.' },
      { label: 'Sauvegardes', value: 'Sauvegardes automatiques de la base de données, conservées 35 jours.' },
      { label: 'Prestataires', value: 'Amazon Web Services (hébergement, stockage, e-mail, IA), Stripe (facturation) et BoldSign (signatures).', link: { label: 'La liste complète (en anglais)' } },
    ],
  },
  industryCore: {
    title: 'Un socle, tous les secteurs',
    body: 'La boucle de décision ne change jamais : preuves, constat, revue, hypothèse, évaluation, conditions du deal. Un pack sectoriel n’ajoute que trois choses : les sources qu’il lit, les constats que ces sources peuvent produire et les ajustements d’évaluation dont le secteur a besoin. Le circuit de revue, les citations, l’isolation des clients et le calcul déterministe restent exactement les mêmes.',
    parts: [
      { title: 'Adaptateurs de preuves', body: 'Lisent les systèmes qui comptent dans le secteur, avec le même contrat d’adaptateur.' },
      { title: 'Types de constats', body: 'Les risques du secteur, rédigés avec leurs citations et tranchés par des personnes.' },
      { title: 'Ajustements d’évaluation', body: 'Paramètres et sensibilités du secteur, branchés sur le même moteur de scénarios.' },
    ],
  },
  plannedNote:
    'Prévu. Les packs sectoriels ne sont construits qu’une fois le socle logiciel éprouvé auprès de clients pilotes, dans l’ordre indiqué. Un partenaire de conception de ce secteur peut contribuer à façonner le pack.',
  announcement: { text: 'Nous accueillons désormais des partenaires de conception pour des deals en cours.', link: { label: 'Réserver une démo' } },
  nameStory: {
    eyebrow: 'Pourquoi Pactlab',
    title: 'Tout grand deal commence par un pacte.',
    teaser:
      'À Rome, un pacte se scellait par deux mains droites jointes et une question solennelle : promets-tu ? Deux mille ans plus tard, la poignée de main reste le moment de vérité. Pactlab est l’endroit où cette promesse est d’abord mise à l’épreuve.',
    chapters: [
      {
        title: 'Pactum : un accord qui fait la paix',
        body: 'Notre mot pacte vient du latin pactum, de pacisci, « convenir », la même racine que pax, la paix. Pour les Romains, le pacte était la façon dont deux parties cessaient de marchander et s’accordaient : sur une frontière, une dette, un mariage, une union de fortunes.',
      },
      {
        title: 'Deux mains droites jointes : le signe de la bonne foi',
        body: 'Les Romains scellaient leurs accords par la dextrarum iunctio, la jonction des mains droites. La main droite appartenait à Fides, déesse de la bonne foi, et les mains jointes figurent sur les pièces et les monuments romains comme son emblème.',
      },
      {
        title: 'Spondesne ? Spondeo. La question avant la promesse',
        body: 'Pour qu’une promesse engage, le droit romain exigeait un échange formel : la stipulatio. Une partie demandait « Promets-tu ? », l’autre répondait « Je promets », dans les mêmes termes, face à face. Un simple accord sans cette forme, un nudum pactum, ne donnait aucune action en justice. Les Romains savaient qu’une poignée de main seule ne suffit pas.',
      },
      {
        title: 'Lab : là où la promesse est mise à l’épreuve',
        body: 'Toute acquisition est un pacte : un prix convenu sur la foi de promesses concernant les revenus, la technologie, les contrats et les personnes. Pactlab est le laboratoire où ces promesses sont confrontées aux preuves, avant que les mains ne se joignent, et longtemps après.',
      },
    ],
    closing: 'Pacte + laboratoire. Testez le pacte avant de le signer.',
  },
  founder: {
    name: 'Kumar Ramachandran',
    role: 'Fondateur, Pactlab',
    title: 'Une excellente entreprise, au juste prix. Puis conserver ce pour quoi vous avez payé.',
    intro:
      'J’ai passé ma carrière à la table des négociations, dans la technologie et dans l’immobilier : éditeurs de logiciels et plateformes, portefeuilles résidentiels et immobilier commercial. Des actifs différents, des contreparties différentes, et chaque fois la même leçon.',
    dealsIntro: 'J’ai vu des entreprises et des biens achetés pour toutes les raisons qui font acheter :',
    deals: [
      { title: 'Croissance du chiffre d’affaires', body: 'Acheter des revenus, des clients et un pipeline plus vite qu’on ne pourrait les construire.' },
      { title: 'Nouveaux marchés', body: 'Entrer sur une zone géographique ou un segment par une entreprise qui y a déjà la confiance.' },
      { title: 'Consolidation', body: 'Racheter un concurrent pour prendre ses clients et sa place sur le marché.' },
      { title: 'Volume et échelle', body: 'Plus de clients sur la même plateforme, plus de logements sous la même gestion, à un coût unitaire plus bas.' },
    ],
    artTitle: 'Fixer le prix d’un deal est un art, pas la recherche du chiffre le plus bas',
    art: [
      'Aucun deal ne se joue sur le seul prix. Chacun met en tension des conditions concurrentes : le prix contre l’earn-out, le séquestre contre la garantie d’indemnisation, la rapidité du closing contre la profondeur de la due diligence, la rétention du vendeur contre le plan de l’acheteur. Bougez l’une, les autres bougent avec elle.',
      'Le deal le moins cher est rarement le plus lucratif. Un prix bas pour une entreprise aux revenus fragiles, au code sans responsable ou à l’état locatif qui ne tient pas n’est pas une affaire ; c’est une remise sur des problèmes que vous paierez plus tard. Un juste prix pour un excellent actif se capitalise.',
    ],
    principle: {
      quote: 'Il vaut bien mieux acheter une entreprise formidable à un prix correct qu’une entreprise correcte à un prix formidable.',
      attribution: 'Warren Buffett, lettre de 1989 aux actionnaires de Berkshire Hathaway, attribuant la leçon à Charlie Munger',
      body: 'La discipline de Munger est celle pour laquelle Pactlab est conçu : savoir si l’entreprise est excellente, décider ce qu’elle vaut pour vous et convenir des conditions qui protègent cette valeur.',
    },
    problemTitle: 'Ce qui manquait à chacun de ces deals',
    problems: [
      {
        title: 'Aucune vision d’ensemble des actifs',
        body: 'Les revenus étaient dans un tableur, le code ou l’état du bien dans une note technique, les contrats dans une data room et les personnes dans une synthèse RH. Personne ne pouvait voir les actifs ensemble, donc personne ne voyait comment ils dépendaient les uns des autres.',
      },
      {
        title: 'Risque et rendement jamais calibrés',
        body: 'Les constats arrivaient en prose, tard, et se retrouvaient rarement dans le prix ou les conditions. Nous négociions sur un modèle qui ignorait ce que la due diligence avait trouvé, sans pouvoir dire quel risque nous prenions pour le rendement attendu.',
      },
      {
        title: 'De la valeur perdue après le closing, surtout les personnes',
        body: 'Une fois le deal conclu, la due diligence finissait dans un tiroir. Les ingénieurs qui tenaient le produit, les responsables de comptes, les spécialistes, le capital humain pour lequel nous avions payé, partaient dans l’année, et la valeur partait avec eux.',
      },
    ],
    visionTitle: 'Pourquoi j’ai créé Pactlab',
    vision:
      'Pactlab est une plateforme unique pour toute la vie d’un deal. Elle montre si l’actif est aussi bon qu’il en a l’air, chiffre chaque constat selon votre tolérance au risque, met les conditions en balance pour que vous négociiez le deal entier et non le seul chiffre de façade, et continue de protéger ce que vous avez acheté après le closing, pour que la valeur payée soit la valeur conservée.',
    phases: [
      { phase: 'Avant le deal', title: 'Voir chaque actif, chiffré selon le risque', body: 'Revenus, technologie, livraison, contrats et capital humain dans une seule vue, chaque constat chiffré selon votre tolérance au risque.' },
      { phase: 'Pendant le deal', title: 'Négocier le deal entier à partir des preuves', body: 'Les risques acceptés alimentent les scénarios de Sextant, le pont de prix d’acquisition, les séquestres et les garanties d’indemnisation, chaque condition remontant à sa source.' },
      { phase: 'Après la fusion', title: 'Suivre et protéger ce que vous avez acheté', body: 'Un plan à cent jours lié à ce que la due diligence a trouvé, avec les personnes clés, la rétention et les risques d’intégration suivis jusqu’à ce que la valeur soit sécurisée.' },
    ],
    signoff: 'Le prix le plus bas est rarement le meilleur deal. Le juste prix pour une excellente entreprise, si.',
  },
  nav: [
    { label: 'Produit' },
    { label: 'Secteurs' },
    { label: 'Tarifs' },
    { label: 'Sécurité' },
    { label: 'Ressources' },
  ],
  resources: [
    { label: 'Deals d’exemple', detail: 'Ouvrez un deal synthétique et suivez-le des preuves jusqu’aux conditions.' },
    { label: 'Études de cas', detail: 'De vrais deals tirés des sources publiques, chaque fait cité.' },
    { label: 'Guides', detail: 'Des listes de contrôle pour les questions que posent les équipes de deal et les fondateurs.' },
    { label: 'Questions et réponses', detail: 'Des réponses pour les acheteurs, les fondateurs et les conseils.' },
    { label: 'Comparaisons', detail: 'Pactlab face aux logiciels d’évaluation, et face à Excel et Copilot.' },
    { label: 'Connecteurs', detail: 'Des preuves tirées directement des systèmes du vendeur.' },
    { label: 'API', detail: 'Vos deals dans vos propres outils et votre assistant IA.' },
    { label: 'Pactlab Rinse', detail: 'Une application de bureau gratuite qui nettoie les documents du deal avant l’envoi.' },
  ],
  modules: withPages(modulePages, {
    revenue: { name: 'Revenus et indicateurs SaaS', summary: 'Des revenus récurrents reconstruits à partir des données de facturation et rapprochés de ce que déclare la direction.' },
    technology: { name: 'Technologie et code', summary: 'Historique des commits, responsabilités et exposition aux licences, lus dans le dépôt plutôt que dans l’entretien.' },
    delivery: { name: 'Santé de la livraison', summary: 'L’historique des sprints et des tickets, qui montre si la feuille de route est tenue.' },
    documents: { name: 'Documents et contrats', summary: 'Des clauses contractuelles extraites avec des citations exactes, à la page près.' },
    findings: { name: 'Constats et revue', summary: 'Un seul endroit où chaque sujet est rédigé, étayé, chiffré et tranché.' },
    valuation: {
      name: 'Sextant : évaluation et conditions du deal',
      summary: 'Sextant transforme les risques acceptés en scénarios et en pont de prix d’acquisition, figés à la soumission et approuvés par une seconde personne.',
    },
    close: {
      name: 'Closing bilatéral',
      summary: 'Des conditions proposées, contre-proposées et convenues par les deux parties au même endroit, signées via votre DocuSign, avec les fonds confirmés.',
    },
    reports: { name: 'Rapports', summary: 'Une vue de direction sur tous les deals, et le dossier complet d’un deal en PDF à transmettre.' },
    assistant: {
      name: 'Pactlab dans votre assistant IA',
      summary: 'Interrogez Claude ou un autre assistant compatible MCP sur vos deals, avec des réponses tirées de Pactlab et citées à partir des preuves.',
    },
  }),
  segments,
  pactCards: {
    technology: { name: 'Acquisition technologique', line: 'Passer un éditeur de logiciels au crible de bout en bout : code, contrats, finances et évaluation.' },
    fintech: { name: 'Fintech', line: 'Contrôler le volume de paiements, les agréments et les taux de pertes au regard des preuves avant de signer.' },
    healthcare: { name: 'Services de santé et healthtech', line: 'Contrôler le mix payeurs, les refus et l’autorisation d’exercer de chaque praticien au regard des preuves.' },
    'telecom-media': { name: 'Télécoms et médias', line: 'Contrôler les chiffres d’abonnés, les fenêtres de droits et qui porte les revenus au regard des exports.' },
    'professional-services': { name: 'Services informatiques et professionnels', line: 'Contrôler la réalisation, la concentration clients et associés et la couverture des apporteurs d’affaires.' },
    'pharma-biotech': { name: 'Pharma et biotech', line: 'Contrôler les affirmations sur le pipeline, les dates des brevets et les paiements de licence au regard des documents.' },
    'ecommerce-dtc': { name: 'E-commerce et DTC', line: 'Contrôler la LTV sur marge de contribution, les revenus par canal et qui détient chaque compte au regard des exports.' },
    multifamily: { name: 'Résidentiel collectif', line: 'Rapprocher l’état locatif et le T-12 du mémorandum d’offre, logement par logement.' },
    'commercial-property': { name: 'Immobilier commercial', line: 'Vérifier l’état locatif face aux baux, les refacturations et la falaise d’échéances avant de fixer le prix.' },
    hotels: { name: 'Hôtellerie', line: 'Vérifier la franchise, le PIP et l’affirmation de RevPAR face aux contrats et au rapport STR.' },
    'small-clinics': { name: 'Petits cabinets', line: 'Contrôler le propriétaire, les prescripteurs et le bail derrière un cabinet de quelques sites.' },
    hospitals: { name: 'Hôpitaux', line: 'Évaluer sur l’EBITDA ajusté du mix payeurs, avec l’activité et l’accréditation en vue.' },
    'multifamily-syndication': { name: 'Syndication résidentielle', line: 'Contrôler le bien et l’offre : rendements, frais et historique de performance.' },
    'music-rights': { name: 'Droits musicaux', line: 'Retracer les revenus, la chaîne des droits et les fenêtres de résiliation de chaque œuvre avant d’acheter le catalogue.' },
    'energy-generation': { name: 'Production d’énergie et droits', line: 'Contrôler les titres, les réserves et chaque passif environnemental avant d’acheter les actifs.' },
    'startup-spv': { name: 'SPV d’investissement en start-up', line: 'Contrôler le tour de table et votre propre véhicule avant de mettre l’argent en commun.' },
    'law-firm': { name: 'Cabinets d’avocats', line: 'Contrôler la structure à deux entités, la réalisation et qui apporte les dossiers.' },
    'venture-raise': { name: 'Venture Raise', line: 'C’est vous qui êtes passé au crible. Voyez d’abord ce que l’investisseur trouvera.' },
  },
};
