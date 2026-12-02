import type { Localized } from '@pactlab/ui';
import type { home as source } from '../en/home';

export const home: Localized<typeof source> = {
  outcomes: {
    'ok-stage': 'パイプラインのステージを更新しました。',
    'stage-forbidden': 'あなたのロールでは、このパクトをパイプライン上で進められません。',
    'stage-error': 'ステージを変更できませんでした。もう一度お試しください。',
  },
  financing: { bidders: '入札者のファイナンス', buyer: '買い手のファイナンス', open: '開く' },
  asking: {
    asking: '希望価格',
    sextant: 'Sextant',
    afterRisks: '承認済みリスク反映後 · {scenario}',
    runScenario: 'Sextantのシナリオを実行して、この価格を検証しましょう。',
    none: '希望価格はまだありません。売り手の価格を記録すると、Sextantで検証できます。',
    openValuation: '評価を開く',
  },
  stats: {
    connected: '接続済みソース',
    connectedValue: '{planned}件中{connected}件',
    evidence: 'エビデンスレコード',
    evidenceHint: 'すべてのレコードはソースまでたどれます',
    attention: '対応が必要なソース',
    failed: '前回の同期に失敗しました',
    healthy: 'すべての同期は正常です',
  },
  chart: {
    title: '希望価格とSextantの比較',
    subtitle: '承認済みの価格付きリスクの反映前と反映後',
    subtitleScenario: '{scenario} · 承認済みの価格付きリスクの反映前と反映後',
    label: 'リスク反映前後のSextantと希望価格の比較',
    categories: { asking: '希望価格', before: 'Sextant(リスク反映前)', after: 'Sextant(リスク反映後)' },
    series: '価値',
    runScenario: 'Sextantのシナリオを実行して、希望価格と比較しましょう。',
    recordAsking: '希望価格を記録すると、Sextantと比較できます。',
  },
  collection: {
    title: 'エビデンスの収集',
    donut: '接続済みのソースと、これから接続するソース',
    connected: '接続済み',
    toConnect: '未接続(予定)',
    notConnected: '未接続',
    description: 'このディールに必要なソースです。APIで接続するか、請求のエクスポートをアップロードしてください。',
    openSources: 'ソースを開く',
    none: '予定されているソースはまだありません。',
  },
  parties: {
    title: '当事者',
    buyer: '買い手',
    seller: '売り手',
    public: '上場',
    publicOn: '上場 · {exchange}',
    private: '非上場',
    legacy: 'このディールは、パクトが買い手と売り手を記録するようになる前に作成されました。',
  },
  diligence: {
    title: 'デューデリジェンス',
    finances: { title: '財務', body: '請求エビデンスに基づくARR、リテンション、突合。' },
    findings: { title: '所見', body: 'レビュー待ちの技術所見。' },
    valuation: { title: '評価', body: 'Sextantのシナリオ、ブリッジ、希望価格。' },
    documents: { title: '文書', body: '正確な引用付きの契約書と提出書類。' },
  },
};
