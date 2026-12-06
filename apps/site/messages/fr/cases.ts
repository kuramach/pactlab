import type { Catalog } from '../../lib/i18n/catalog';

/** French case studies (machine translation, T-171; the full study since T-214l). Quotations are translated; the sources are listed in English, as published. */
export const cases: Catalog['cases'] = {
  'kroger-albertsons': {
    title: 'Pourquoi la fusion Kroger–Albertsons a échoué ?',
    outcome: { label: 'Bloquée en justice' },
    line: 'Kroger / Albertsons (2022–2024) : bloquée le même jour par des tribunaux fédéral et d’État. La leçon : un remède doit répondre au chevauchement, et cela peut se tester avant la signature.',
    description: 'Pourquoi la fusion Kroger–Albertsons de 24,6 Md$ a été bloquée en 2024, et comment Pactlab rend un paquet de cessions solide.',
    lesson:
      'Chaque défaut retenu par les tribunaux figurait dans les données avant le blocage du deal : des marchés qui se chevauchent, un remède plus petit que ce que l’accord permettait, des magasins plus faibles cédés, un paquet disparate, un acheteur sans antécédents, un engagement que personne ne pouvait faire respecter. Pactlab fait de chacun un contrôle qui s’exécute sur chaque deal dont les implantations se chevauchent – dès le pré-filtrage –, pour que l’équipe suivante voie le défaut tant qu’elle peut encore changer le paquet, le prix ou la décision.',
    deal: [
      { text: 'Le 14 octobre 2022, Kroger a accepté d’acquérir Albertsons pour environ 24,6 milliards de dollars dette nette comprise – 34,10 dollars par action en numéraire –, réunissant deux des plus grands exploitants de supermarchés des États-Unis.' },
      { text: 'L’accord de fusion engageait les deux parties à des « efforts raisonnables maximaux » pour obtenir l’autorisation, traitait la cession de « plus de 650 magasins » comme un événement de cession significatif et prévoyait une indemnité de rupture de 600 000 000 dollars payable par Kroger dans certaines circonstances.' },
      { text: 'En septembre 2023, les parties ont convenu de céder 413 magasins, des enseignes et huit centres de distribution à C&S Wholesale Grocers ; le 22 avril 2024, elles ont porté le paquet à 579 magasins.' },
    ],
    defects: [
      {
        name: 'Chevauchement sur les marchés locaux',
        record: { text: 'Le 26 février 2024, la FTC, rejointe par un groupe transpartisan de neuf procureurs généraux d’États, a saisi la justice pour bloquer le deal, soutenant qu’il éliminerait la concurrence directe entre supermarchés présents sur les mêmes marchés locaux et ferait monter les prix.' },
        check: 'Filtrage de la concentration des marchés locaux',
        phase: 'Pré-diligence',
        how: 'Calcule l’IHH avant et après la fusion sur chaque marché local où les implantations se chevauchent, signale les marchés qui atteignent la présomption des Merger Guidelines de 2023 (IHH supérieur à 1 800 avec une hausse de plus de 100, ou une part supérieure à 30 %), et nomme les marchés où les deux parties sont les seuls concurrents à service complet – avant même qu’un remède existe.',
      },
      {
        name: 'Atteinte au marché du travail',
        record: { text: 'La FTC soutenait que Kroger et Albertsons sont les deux plus grands employeurs de salariés syndiqués de la distribution alimentaire aux États-Unis, qu’ils se disputent ces salariés et que la fusion effacerait cette concurrence et affaiblirait leur pouvoir de négociation.' },
        check: 'Filtrage de l’exposition sociale',
        phase: 'Pré-diligence',
        how: 'Mesure le taux de syndicalisation et les conventions collectives communes sur les marchés qui se chevauchent, en traitant le travail comme une théorie du dommage à part entière plutôt que comme une note de bas de page.',
      },
      {
        name: 'Un remède trop petit et mal armé',
        record: { text: 'En accordant à la FTC une injonction préliminaire le 10 décembre 2024, le tribunal fédéral de l’Oregon a relevé « de nombreuses preuves que la cession n’est pas d’une ampleur suffisante pour concurrencer efficacement l’entité fusionnée et qu’elle est structurée d’une manière qui désavantagera sensiblement C&S en tant que concurrent ». Le paquet proposait 579 magasins, contre le seuil de 650 magasins envisagé par l’accord.' },
        check: 'Contrôles de la marge disponible et de la sélection des actifs',
        phase: 'Diligence',
        how: 'Met le paquet en regard du plafond de cession prévu par l’accord de fusion et chiffre la marge inutilisée en sites et en pourcentage ; compare la performance des sites cédés à celle des sites conservés par les parties sur les mêmes marchés, pour qu’un paquet biaisé vers les actifs les plus faibles apparaisse comme une distribution, non comme une impression.',
      },
      {
        name: 'Un assemblage, pas une entreprise',
        record: { text: 'La FTC a décrit la proposition comme un « fourre-tout » de magasins, d’enseignes, de marques et d’autres actifs « bricolé », destiné à être exploité par une entreprise ayant une expérience limitée de la gestion de supermarchés.' },
        check: 'Score de cohérence du paquet',
        phase: 'Diligence',
        how: 'Évalue si un paquet peut fonctionner seul comme une entreprise – logistique, systèmes, enseignes et regroupement régional communs –, chaque donnée étant visible, pour qu’une équipe voie exactement quoi changer pour faire évoluer le score.',
      },
      {
        name: 'Un acheteur du remède sans antécédents opérationnels',
        record: { text: 'C&S, avant tout grossiste alimentaire, exploitait 23 supermarchés au moment de la contestation. Une décennie plus tôt, Haggen – une chaîne de 18 magasins – avait racheté 146 magasins cédés lors de la fusion Albertsons–Safeway et s’était déclarée en faillite en 2015.' },
        check: 'Viabilité de l’acheteur du remède',
        phase: 'Diligence',
        how: 'Évalue l’acquéreur de la cession comme toute contrepartie : ses antécédents dans l’exploitation de ce métier à cette échelle, et des signaux de précédents lorsqu’un remède antérieur impliquant les mêmes parties ou le même type d’acheteur a échoué.',
      },
      {
        name: 'Un engagement qui n’a pesé pour rien',
        record: { text: 'Kroger s’est engagée à investir 1 milliard de dollars dans des baisses de prix ; le tribunal fédéral a jugé que « la promesse d’un investissement dans les prix n’est pas juridiquement contraignante, et le tribunal doit accorder un poids limité à une promesse non contraignante faite au cours de cette procédure ».' },
        check: 'Notation de la qualité des engagements',
        phase: 'Diligence',
        how: 'Note chaque engagement pris envers les autorités ou les contreparties selon sa mesure, son application et sa durée ; un engagement qui n’a rien de tout cela est marqué invérifiable et tenu à l’écart de tout argumentaire destiné aux autorités.',
      },
      {
        name: 'Bloquée deux fois le même jour',
        record: { text: 'Le 10 décembre 2024, le tribunal fédéral de l’Oregon a suspendu la fusion à titre préliminaire et, le même jour, le juge Marshall Ferguson de la King County Superior Court l’a interdite définitivement en vertu du droit de l’État de Washington. Kroger et Albertsons ont abandonné le deal ; Kroger a résilié l’accord avec C&S.' },
        check: 'Suivi des engagements et de la certitude du deal',
        phase: 'Diligence',
        how: 'Suit les clauses de certitude de l’accord comme éléments de registre – niveau d’efforts, plafond de cession, date butoir, qui paie quelle indemnité –, avec l’âge du deal et le compte à rebours jusqu’à la date limite toujours visibles, et intègre l’exposition à l’indemnité de rupture et le coût attendu du remède au pont d’évaluation comme lignes chiffrées qu’une personne confirme.',
      },
    ],
    standing: {
      asOf: '28 octobre 2026',
      facts: [
        { text: 'Albertsons a assigné Kroger devant la Delaware Court of Chancery, soutenant que Kroger a manqué à l’accord de fusion – notamment à ses obligations d’efforts – et réclamant plus de 9,3 milliards de dollars, dont l’indemnité de rupture de 600 millions de dollars. Kroger conteste ces demandes et affirme ne devoir aucune indemnité de rupture, Albertsons n’ayant pas respecté ses propres engagements.' },
        { text: 'Un procès sans jury devant la Court of Chancery a commencé le 19 octobre 2026. Aucune décision n’avait été rendue à la date de cette page ; il s’agit toujours d’allégations.' },
      ],
    },
    dataset: { name: 'Cas 1 : Meridian / Harvest Lane (synthétique)' },
  },
};
