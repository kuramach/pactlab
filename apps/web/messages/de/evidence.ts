import type { Localized } from '@pactlab/ui';
import type { evidence as source } from '../en/evidence';

/** Nachweise und Herkunft eines Pacts (T-172i): maschinell übersetzt, wartet auf muttersprachliche Prüfung. */
export const evidence: Localized<typeof source> = {
  title: 'Nachweise',
  intro: 'Normalisierte Quelldatensätze. Öffnen Sie einen, um ihn bis zu seinem Quellsystem zurückzuverfolgen.',
  filter: {
    aria: 'Nachweise filtern',
    type: 'Typ',
    allTypes: 'Alle Typen',
    visibility: 'Sichtbarkeit',
    any: 'Beliebig',
    buyerOnly: 'Nur Käufer',
    shared: 'Mit dem Target geteilt',
    recordId: 'ID des Quelldatensatzes',
    apply: 'Anwenden',
  },
  empty: { title: 'Keine Nachweise', description: 'Keine Nachweise passen zu diesen Filtern. Starten Sie eine Synchronisierung über eine Verbindung, um Quelldatensätze zu übernehmen.' },
  table: { sourceRecord: 'Quelldatensatz', type: 'Typ', source: 'Quelle', observed: 'Beobachtet', visibility: 'Sichtbarkeit', sharedShort: 'Geteilt', trust: 'Vertrauen' },
  lineage: {
    sourceRecordCrumb: 'Quelldatensatz {id}',
    sourceRecord: 'Quelldatensatz',
    synthetic: 'Synthetische Testdaten',
    live: 'Live-Quelle',
    title: 'Herkunft',
    description: 'Vom Quellsystem bis zu diesem Nachweis.',
    canonical: 'Kanonischer Datensatz',
    canonicalDescription: 'Normalisierte Felder. Leere Quellzellen werden als fehlend gezeigt, nie aufgefüllt.',
    missing: 'fehlt',
    otherVersions: 'Andere Versionen',
    older: 'ältere Version',
    newer: 'neuere Version',
    steps: { one: '{count} Schritt', other: '{count} Schritte' },
  },
};
