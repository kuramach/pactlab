import type { Localized } from '@pactlab/ui';
import type { featureRequests as source } from '../en/featureRequests';

/** 設定 → 機能のリクエスト (T-176)。 */
export const featureRequests: Localized<typeof source> = {
  breadcrumbs: { home: 'ホーム', settings: '設定' },
  title: '機能のリクエスト',
  description: 'ヘルプチャットでお願いした内容と、チームの判断です。「承認済み」はタスクがあるという意味で、日程の約束ではありません。',
  seeAll: 'すべて見る',
  empty: { title: 'リクエストはまだありません', description: 'Pactlab にまだない機能をヘルプチャットで伝え、確認すると、チーム向けにここへ記録されます。' },
  pager: 'リクエストのページ',
  status: {
    SUBMITTED: { label: '送信済み', detail: 'チームがリクエストを受け取り、確認します。' },
    IN_TRIAGE: { label: '検討中', detail: 'チームが内容を確認しています。' },
    NEEDS_INFO: { label: '質問があります', detail: 'チームから質問があります。お答えいただくとリクエストが再開されます。' },
    APPROVED: { label: '承認済み', detail: 'タスクがあります。日程の約束ではなく、計画された時点で作成されます。' },
    DECLINED: { label: '見送り', detail: 'チームはこれを作らないと判断しました。' },
    SHIPPED: { label: '提供開始', detail: '作成され、利用できます。' },
  },
  askedOn: '{date} にリクエスト',
  updatedOn: '{date} に更新',
  reason: 'チームの理由:',
  task: 'タスク {task} があります。',
  whatsNew: '新着情報で見る',
  teamAsks: 'チームからの質問: {question}',
  answerLabel: '{reference} の質問に答える',
  send: '回答を送る',
};
