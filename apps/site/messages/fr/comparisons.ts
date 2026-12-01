import type { Catalog } from '../../lib/i18n/catalog';

/**
 * French comparison page (machine translation, T-171). What it says about the other product is a
 * translation of its public product page as checked in October 2026; the source link stays English.
 */
export const comparisons: Catalog['comparisons'] = {
  'valuation-software': {
    title: 'Pactlab comparé aux logiciels d’évaluation M&A',
    description: 'En quoi Pactlab diffère des logiciels d’évaluation et de modélisation de deals comme MoneySoft DealSense : une due diligence fondée sur les preuves, avec des constats qui se répercutent dans le prix.',
    intro: 'Un logiciel d’évaluation modélise un deal à partir des états financiers que vous saisissez. Pactlab intervient plus tôt : il teste les preuves derrière ces états, consigne ce qu’il trouve et reporte les constats acceptés dans l’évaluation. Les deux répondent à des questions différentes, et beaucoup d’équipes utilisent les deux.',
    them: 'MoneySoft DealSense',
    rows: [
      { topic: 'Point de départ', them: 'États financiers historiques saisis par l’utilisateur ou importés depuis Excel ou un CSV.', pactlab: 'Données sources : exports de facturation, dépôts de code, outils de suivi des tickets, documents et extraits sectoriels.' },
      { topic: 'Constats de due diligence', them: 'Non décrits sur sa page produit.', pactlab: 'Rédige des constats à partir des preuves, chacun avec une citation ; un réviseur désigné accepte, rejette ou demande des justificatifs.' },
      { topic: 'Évaluation', them: 'Évaluation d’entreprise, prix et structuration du deal, projections, ROI et analyse relutive/dilutive.', pactlab: 'Scénarios versionnés (multiple d’ARR, DCF et méthodes sectorielles) avec les constats acceptés reliés au pont de prix.' },
      { topic: 'Code et livraison', them: 'Non décrits sur sa page produit.', pactlab: 'Lit l’historique du dépôt et les outils de suivi des tickets pour les responsabilités, les licences et la santé de la livraison ; ne conserve jamais le code source.' },
      { topic: 'Données de transactions comparables', them: 'Intégrations optionnelles avec des bases comme DealStats, BIZCOMPS et RMA Annual Statement Studies.', pactlab: 'Comparables enregistrés avec leur source, à côté des scénarios fondés sur les preuves.' },
      { topic: 'Rapports', them: 'Évaluations, pitchbooks et mémorandums d’information, propositions d’acquisition et term sheets.', pactlab: 'Constats, registre des affirmations, scénarios d’évaluation et conditions du deal proposées, chacun traçable jusqu’aux preuves.' },
      { topic: 'Où il fonctionne', them: 'Poste de travail Windows, ou bureau à distance Windows, serveur Terminal ou Citrix.', pactlab: 'Dans le navigateur, chaque deal isolé par la sécurité au niveau des lignes dans la base de données.' },
    ],
    conclusion: 'Utilisez un logiciel d’évaluation pour modéliser un deal à partir de comptes convenus. Utilisez Pactlab pour établir quels comptes les preuves justifient, quels risques elles révèlent et comment ces constats modifient le prix, avec une personne qui valide chaque étape.',
    sources: [{ label: 'MoneySoft : page produit DealSense (en anglais)' }],
  },
  'datasite': {
    title: 'Pactlab comparé à Datasite',
    description: 'En quoi Pactlab diffère de Datasite, la salle de données virtuelle sur laquelle reposent de nombreux deals plus importants : sources testées directement, constats avec citations et évaluation dans la même plateforme.',
    intro: 'Datasite est une salle de données virtuelle : l’endroit où une équipe de deal partage et examine des documents, avec une IA pour aider sur les questions. Pactlab intervient une étape plus loin : il lit les données sources elles-mêmes, les teste, consigne ce qu’il trouve et répercute les constats acceptés dans l’évaluation et les conditions proposées. Les deux répondent à des questions différentes, et un deal peut garder sa salle et ajouter Pactlab comme couche de jugement.',
    them: 'Datasite',
    rows: [
      { topic: 'Point de départ', them: 'Une salle de documents que l’équipe de deal charge et organise.', pactlab: 'Données sources lues et testées directement : exports de facturation, dépôts de code, outils de suivi de tickets, documents et systèmes sources vérifiés.' },
      { topic: 'Ce que fait l’IA', them: 'Rédaction de Q&R, navigation dans les documents, recherche sémantique, synthèses et caviardage dans la salle ; les réponses renvoient au document dont elles proviennent et sont revues par l’équipe avant d’aller aux acquéreurs.', pactlab: 'Constats rédigés à partir des preuves, chacun avec une citation, acceptés ou rejetés par un relecteur nommé, puis repris dans l’évaluation et les conditions de deal proposées.' },
      { topic: 'Évaluation', them: 'Non décrite sur ses pages produit.', pactlab: 'Scénarios versionnés, avec les constats acceptés reliés au pont du prix d’acquisition.' },
      { topic: 'Vérification', them: 'Les documents du vendeur sont pris tels que chargés ; ses pages décrivent des contrôles sur les réponses de l’IA, pas sur les documents.', pactlab: 'Une échelle de confiance : extractions du système de référence, triangulation entre systèmes indépendants et analyse forensique de la source elle-même.' },
      { topic: 'Côtés', them: 'Espaces de travail pour les équipes vendeur et acquéreur, avec des autorisations définies dans la salle.', pactlab: 'Rôles par pact, avec une couche confidentielle pour l’acquéreur et une pour le vendeur dans la même plateforme.' },
      { topic: 'Prix', them: 'Personnalisé et chiffré pour chaque transaction.', pactlab: 'Par deal, publié.' },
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
};
