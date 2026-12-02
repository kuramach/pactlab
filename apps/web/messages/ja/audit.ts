import type { Localized } from '@pactlab/ui';
import type { audit as source } from '../en/audit';

/** 監査ログ(T-172d): 機械翻訳。ネイティブによるレビュー待ち。 */
export const audit: Localized<typeof source> = {
  home: 'ホーム',
  title: '監査ログ',
  description: '組織内の機微な閲覧、変更、承認、拒否のすべてを、ハッシュで連鎖した証跡として記録します。時刻はお使いのタイムゾーンで表示します。',
  adminsOnly: '管理者のみ',
  adminsOnlyDescription: '監査ログへのアクセスは、組織のオーナーまたは管理者に依頼してください。',
  backHome: 'ホームに戻る',
  emptyTitle: 'まだ記録はありません',
  emptyDescription: 'チームの作業に応じてイベントがここに表示されます。',
  columns: { when: '日時', who: '実行者', what: '内容', deal: 'ディール', outcome: '結果' },
  system: 'システム',
  organization: '組織',
  outcomes: { SUCCEEDED: '成功', ALLOWED: '許可', DENIED: '拒否', FAILED: '失敗' },
  newest: '最新',
  older: '以前',
};
