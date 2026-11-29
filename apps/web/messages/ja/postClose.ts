import type { Localized } from '@pactlab/ui';
import type { postClose as source } from '../en/postClose';

/** パクトのクロージング後(T-172i): 機械翻訳。ネイティブによる確認待ち。 */
export const postClose: Localized<typeof source> = {
  outcomes: {
    'ok-updated': '項目を更新しました。',
    invalid: '項目の入力内容を確認して、もう一度お試しください。',
    conflict: '他の人がその間にこの項目を変更しました。再読み込みしてもう一度お試しください。',
    forbidden: '御社の役割では、このディールのクロージング後の項目を変更できません。',
  },
  refreshed: 'デューデリジェンスから台帳を更新しました: 新規項目 {count} 件。',
  registers: {
    ASSET: { title: '維持すべき資産', description: 'デューデリジェンスで価値を担うと判明したもの(承認済みのクッション)。それぞれ決められた頻度で見直します。' },
    WATCH: { title: '監視項目', description: '承認済みの価格付きリスクに基づく、エスクローの解除と補償請求期間。' },
    ACTION: { title: 'アクション', description: '価格付きの是正と、クロージング時点で未解決の所見。' },
  },
  statuses: { OPEN: '未完了', DONE: '完了', LAPSED: '失効' },
  cadences: { MONTHLY: '毎月', QUARTERLY: '四半期ごと', ANNUAL: '年1回' },
  item: {
    sourceFinding: '元の所見 →',
    owner: '担当: {name}',
    notAssigned: '未割り当て',
    due: ' · 期限 {date}',
    reviewed: ' · レビュー頻度: {cadence}',
    note: ' · 「{note}」',
    update: '更新',
    status: 'ステータス',
    open: '未完了',
    done: '完了',
    lapsed: '失効',
    ownerLabel: '担当',
    dueLabel: '期限',
    review: 'レビュー',
    monthly: '毎月',
    quarterly: '四半期ごと',
    annually: '年1回',
    noteLabel: 'メモ',
    save: '保存',
  },
  title: 'クロージング後',
  intro: '取得したものを維持し、高めます。これらの台帳は、パクトのクロージング時にデューデリジェンス(承認済みの所見と価格付きリスク)から生成され、再入力は不要です。',
  agreed: {
    title: '合意済みの条件',
    description: 'バージョン {version}、{date} に双方が合意。',
    badge: '合意済み v{version}',
  },
  notClosed: { title: 'まだクローズしていません', description: 'クロージング後の台帳は、パクトが「クローズ」に移行すると生成されます。' },
  refresh: 'デューデリジェンスから更新',
  none: 'デューデリジェンスから生成された項目はありません。',
};
