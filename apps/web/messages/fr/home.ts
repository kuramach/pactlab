import type { Localized } from '@pactlab/ui';
import type { home as source } from '../en/home';

export const home: Localized<typeof source> = {
  outcomes: {
    'ok-stage': 'Étape du pipeline mise à jour.',
    'stage-forbidden': 'Votre rôle ne permet pas de faire avancer ce pacte dans le pipeline.',
    'stage-error': 'L’étape n’a pas pu être modifiée. Réessayez.',
  },
  financing: { bidders: 'Financement des soumissionnaires', buyer: 'Financement de l’acquéreur', open: 'Ouvrir' },
  asking: {
    asking: 'Prix demandé',
    sextant: 'Valorisation',
    afterRisks: 'après les risques acceptés · {scenario}',
    runScenario: 'Lancez un scénario de valorisation pour tester ce prix.',
    none: 'Aucun prix demandé pour l’instant. Saisissez le prix du vendeur pour le tester dans la valorisation (Sextant).',
    openValuation: 'Ouvrir la valorisation',
  },
  stats: {
    connected: 'Sources connectées',
    connectedValue: '{connected} sur {planned}',
    evidence: 'Enregistrements de preuve',
    evidenceHint: 'Chaque enregistrement remonte à sa source',
    attention: 'Sources à traiter',
    failed: 'Dernière synchronisation en échec',
    healthy: 'Toutes les synchronisations sont saines',
  },
  chart: {
    title: 'Prix demandé et valorisation',
    subtitle: 'avant et après les risques chiffrés acceptés',
    subtitleScenario: '{scenario} · avant et après les risques chiffrés acceptés',
    label: 'Prix demandé comparé à la valorisation avant et après les risques',
    categories: { asking: 'Prix demandé', before: 'Valorisation avant risques', after: 'Valorisation après risques' },
    series: 'Valeur',
    runScenario: 'Lancez un scénario de valorisation pour le comparer au prix demandé.',
    recordAsking: 'Saisissez le prix demandé pour le comparer à la valorisation.',
  },
  collection: {
    title: 'Collecte des éléments de preuve',
    donut: 'Sources connectées et restant à connecter',
    connected: 'Connectée',
    toConnect: 'À connecter',
    notConnected: 'Non connectée',
    description: 'Les sources dont ce pacte a besoin. Connectez chacune par son API ou importez des exports de facturation.',
    openSources: 'Ouvrir les sources',
    none: 'Aucune source prévue pour l’instant.',
  },
  parties: {
    title: 'Parties',
    buyer: 'Acquéreur',
    seller: 'Vendeur',
    public: 'Coté',
    publicOn: 'Coté · {exchange}',
    private: 'Non coté',
    legacy: 'Ce pacte a été créé avant que les pactes n’enregistrent l’acquéreur et le vendeur.',
  },
  diligence: {
    title: 'Due diligence',
    finances: { title: 'Finances', body: 'ARR, rétention et rapprochement à partir des preuves de facturation.' },
    findings: { title: 'Constats', body: 'Constats technologiques en attente de relecture.' },
    valuation: { title: 'Valorisation', body: 'Scénarios, pont de valorisation et prix demandé.' },
    documents: { title: 'Documents', body: 'Contrats et dépôts avec citations exactes.' },
  },
};
