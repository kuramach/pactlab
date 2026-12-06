import type { Catalog } from '../../lib/i18n/catalog';

/**
 * French comparison page (machine translation, T-171). What it says about the other product is a
 * translation of its public product page as checked in October 2026; the source link stays English.
 */
export const comparisons: Catalog['comparisons'] = {
  'valuation-software': {
    title: 'Pactlab comparé aux logiciels d’évaluation M&A',
    description: 'En quoi Pactlab diffère des logiciels d’évaluation comme MoneySoft DealSense : une due diligence fondée sur les preuves, qui fixe le prix.',
    intro: 'Un logiciel d’évaluation modélise un deal à partir des états financiers que vous saisissez. Pactlab intervient plus tôt : il teste les preuves derrière ces états, consigne ce qu’il trouve et reporte les constats acceptés dans l’évaluation. Les deux répondent à des questions différentes, et beaucoup d’équipes utilisent les deux.',
    them: 'MoneySoft DealSense',
    rows: [
      { topic: 'Point de départ', them: 'États financiers historiques saisis par l’utilisateur ou importés depuis Excel ou un CSV.', pactlab: 'Données sources : exports de facturation, dépôts de code, outils de suivi des tickets, documents et extraits sectoriels.' },
      { topic: 'Constats de due diligence', them: 'Non décrits sur sa page produit.', pactlab: 'Rédige des constats à partir des preuves, chacun avec une citation ; un réviseur désigné accepte, rejette ou demande des justificatifs.' },
      { topic: 'Évaluation', them: 'Évaluation d’entreprise, prix et structuration du deal, projections, ROI et analyse relutive/dilutive.', pactlab: 'Scénarios versionnés (multiple d’ARR, DCF et méthodes sectorielles) avec les constats acceptés reliés au pont de prix.' },
      { topic: 'Code et livraison', them: 'Non décrits sur sa page produit.', pactlab: 'Lit l’historique du dépôt et les outils de suivi des tickets pour les responsabilités, les licences et la santé de la livraison ; ne conserve jamais le code source.' },
      { topic: 'Données de transactions comparables', them: 'Intégrations optionnelles avec des bases comme DealStats, BIZCOMPS et RMA Annual Statement Studies.', pactlab: 'Comparables enregistrés avec leur source, à côté des scénarios fondés sur les preuves.' },
      { topic: 'Rapports', them: 'Évaluations, pitchbooks et mémorandums d’information, propositions d’acquisition et term sheets.', pactlab: 'Constats, registre des affirmations, scénarios d’évaluation et conditions du deal proposées, chacun traçable jusqu’aux preuves.' },
      { topic: 'Contrôles au choix', them: 'Non décrit sur sa page produit.', pactlab: 'Lentilles : vous choisissez à la création du pacte les contrôles qui correspondent à la forme du deal ; une lentille désactivée ne demande rien.' },
      { topic: 'Où il fonctionne', them: 'Poste de travail Windows, ou bureau à distance Windows, serveur Terminal ou Citrix.', pactlab: 'Dans le navigateur, chaque deal isolé par la sécurité au niveau des lignes dans la base de données.' },
    ],
    conclusion: 'Utilisez un logiciel d’évaluation pour modéliser un deal à partir de comptes convenus. Utilisez Pactlab pour établir quels comptes les preuves justifient, quels risques elles révèlent et comment ces constats modifient le prix, avec une personne qui valide chaque étape.',
    sources: [{ label: 'MoneySoft : page produit DealSense (en anglais)' }],
  },
  'datasite': {
    title: 'Pactlab comparé à Datasite',
    description: 'Pactlab face à Datasite, la salle de données de nombreux grands deals : sources testées directement, constats cités, évaluation sur une seule plateforme.',
    intro: 'Datasite est une salle de données virtuelle : l’endroit où une équipe de deal partage et examine des documents, avec une IA pour aider sur les questions. Pactlab intervient une étape plus loin : il lit les données sources elles-mêmes, les teste, consigne ce qu’il trouve et répercute les constats acceptés dans l’évaluation et les conditions proposées. Les deux répondent à des questions différentes, et un deal peut garder sa salle et ajouter Pactlab comme couche de jugement.',
    them: 'Datasite',
    rows: [
      { topic: 'Point de départ', them: 'Une salle de documents que l’équipe de deal charge et organise.', pactlab: 'Données sources lues et testées directement : exports de facturation, dépôts de code, outils de suivi de tickets, documents et systèmes sources vérifiés.' },
      { topic: 'Ce que fait l’IA', them: 'Rédaction de Q&R, navigation dans les documents, recherche sémantique, synthèses et caviardage dans la salle ; les réponses renvoient au document dont elles proviennent et sont revues par l’équipe avant d’aller aux acquéreurs.', pactlab: 'Constats rédigés à partir des preuves, chacun avec une citation, acceptés ou rejetés par un relecteur nommé, puis repris dans l’évaluation et les conditions de deal proposées.' },
      { topic: 'Évaluation', them: 'Non décrite sur ses pages produit.', pactlab: 'Scénarios versionnés, avec les constats acceptés reliés au pont du prix d’acquisition.' },
      { topic: 'Vérification', them: 'Les documents du vendeur sont pris tels que chargés ; ses pages décrivent des contrôles sur les réponses de l’IA, pas sur les documents.', pactlab: 'Une échelle de confiance : extractions du système de référence, triangulation entre systèmes indépendants et analyse forensique de la source elle-même.' },
      { topic: 'Côtés', them: 'Espaces de travail pour les équipes vendeur et acquéreur, avec des autorisations définies dans la salle.', pactlab: 'Rôles par deal, avec une couche confidentielle pour l’acquéreur et une pour le vendeur dans la même plateforme.' },
      { topic: 'Prix', them: 'Personnalisé et chiffré pour chaque transaction.', pactlab: 'Par deal, publié.' },
      { topic: 'Contrôles au choix', them: 'Non décrit sur ses pages produit.', pactlab: 'Lentilles : vous choisissez à la création du pacte les contrôles qui correspondent à la forme du deal ; une lentille désactivée ne demande rien.' },
      { topic: 'Échelle et références', them: 'Annonce plus de 16 000 nouvelles transactions par an, des certifications de sécurité ISO/IEC et une attestation d’audit indépendante, et une équipe de support disponible 24 h/24, 7 j/7. Pactlab n’égale pas ce parcours.', pactlab: 'Plus récent et plus petit : il n’a pas mené des milliers de transactions et ne revendique pas le parcours de certification de Datasite. Si vous avez besoin d’une salle avec ce parcours et d’un support humain permanent, Datasite est le meilleur choix.' },
    ],
    conclusion: 'Utilisez une salle de données pour partager des documents avec l’autre partie et mener le processus de questions-réponses, à une échelle que Datasite a prouvée. Utilisez Pactlab pour confronter ce que disent ces documents aux données sources, décider quels constats tiennent et voir comment ils changent le prix — avec une personne qui valide chaque étape. Beaucoup d’équipes voudront les deux.',
    sources: [
      { label: 'Datasite : page produit Diligence (en anglais)' },
      { label: 'Datasite : page produit Acquire (en anglais)' },
      { label: 'Datasite : l’IA chez Datasite (en anglais)' },
      { label: 'Datasite : à propos (en anglais)' },
      { label: 'Datasite : support Assist (en anglais)' },
    ],
  },
  'excel-and-copilot': {
    title: 'Pactlab comparé à Excel et Copilot',
    description: 'Ce qui distingue Pactlab d’Excel avec Microsoft Copilot : preuves vérifiées face au vendeur, constats cités et valorisation déterministe.',
    intro: 'La plupart des équipes de transaction modélisent dans Excel, et beaucoup utilisent désormais Copilot. Pactlab ne remplace pas le classeur. Il intervient plus tôt : il lit les preuves, vérifie les déclarations du vendeur et intègre les constats acceptés dans des scénarios de prix, de sorte que les chiffres sur lesquels l’équipe modélise ont déjà été contrôlés.',
    them: 'Excel + Copilot',
    rows: [
      { topic: 'Point de départ', them: 'Les chiffres sont saisis ou collés dans le classeur ; Copilot dans Excel travaille avec le classeur, le construit et le modifie, génère des formules et analyse ses données.', pactlab: 'Des preuves lues dans les systèmes sources et les documents ; chaque chiffre renvoie à un document et une page ou à une extraction vérifiée.' },
      { topic: 'Vérifier les déclarations', them: 'Le modèle utilise les données qu’on lui donne ; rien dans le classeur ne confronte les chiffres du vendeur aux déclarations de la direction.', pactlab: 'Un registre des déclarations consigne chaque déclaration de la direction comme confirmée, contredite ou non vérifiée, avec la source des deux côtés.' },
      { topic: 'L’IA', them: 'Copilot crée des graphiques, des tableaux croisés dynamiques et des formules et dégage des analyses ; selon Microsoft, vous gardez le contrôle de ce qu’il modifie. Il peut fonder ses réponses sur des résultats web avec citations.', pactlab: 'L’IA rédige des constats qu’un relecteur nommé doit accepter ; un constat sans citation vérifiable dans les preuves du dossier ne peut pas être accepté. L’ARR et la valorisation sont du code déterministe, jamais une sortie de modèle.' },
      { topic: 'Erreurs et versions', them: 'Erreurs de formule, liens rompus et fichiers nommés final_v7.xlsx : c’est à l’équipe de les repérer ; la piste d’audit est ce que l’équipe tient à jour.', pactlab: 'Hypothèses versionnées, un seul dossier par deal et une piste d’audit de qui a décidé quoi.' },
      { topic: 'Confidentialité', them: 'Le classeur va partout où on l’envoie par e-mail.', pactlab: 'Des rôles par deal, avec des couches confidentielles acheteur et vendeur appliquées côté serveur.' },
      { topic: 'Résultat', them: 'Un chiffre, un graphique ou un modèle dans un classeur.', pactlab: 'Constats, registre des déclarations, scénarios de valorisation, conditions de transaction proposées et liste de contrôle de clôture.' },
      { topic: 'Contrôles au choix', them: 'L’équipe décide, deal par deal, des contrôles à intégrer au classeur.', pactlab: 'Lentilles : vous choisissez à la création du pacte les contrôles qui correspondent à la forme du deal ; une lentille désactivée ne demande rien.' },
      { topic: 'La ligne honnête', them: 'Excel est déjà sur le bureau de chaque analyste et d’une grande souplesse ; Copilot est disponible là où votre abonnement Microsoft 365 et les paramètres de votre organisation l’incluent, beaucoup d’entreprises ont donc déjà les licences.', pactlab: 'Pactlab est un outil de plus à adopter. Son argument : rendre le classeur fiable, pas le remplacer.' },
      { topic: 'Mieux ensemble', them: 'L’équipe modélise comme d’habitude.', pactlab: 'Pactlab lit les tableurs comme preuves via des imports guidés et intègre les constats acceptés dans des scénarios, de sorte que l’équipe travaille sur des données vérifiées plutôt que sur les déclarations brutes du vendeur saisies à la main.' },
    ],
    conclusion: 'Gardez Excel et Copilot pour modéliser. Ajoutez Pactlab pour établir quels chiffres les preuves étayent, ce que les déclarations du vendeur supportent et ce que chaque constat accepté change au prix — avec une personne qui valide chaque étape.',
    sources: [{ label: 'Microsoft : Prise en main de Copilot dans Excel (en anglais)' }],
  },
};
