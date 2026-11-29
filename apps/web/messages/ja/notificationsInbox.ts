import type { Localized } from '@pactlab/ui';
import type { notificationsInbox as source } from '../en/notificationsInbox';

/** ベルの先の受信トレイ(T-172d): 機械翻訳。ネイティブによるレビュー待ち。 */
export const notificationsInbox: Localized<typeof source> = {
  home: 'ホーム',
  title: '通知',
  description: 'パクトで変わったこと。「今すぐ対応」はすぐにメールで届き、それ以外はダイジェストにまとまります。方法は「設定 → 通知」で選べます。',
  markAllRead: 'すべて既読にする',
  show: '表示',
  all: 'すべて',
  unread: '未読',
  settings: '通知設定',
  nothingUnread: '未読はありません',
  nothingYet: 'まだありません',
  emptyDescription: 'パクトに変更があると、ここに表示されます。',
  unreadPrefix: '未読:',
  actNow: '今すぐ対応',
  emailNotes: {
    SENT: 'メール送信済み',
    SUPPRESSED: 'メール未送信: アドレスが不達またはスパム報告となっています。管理者にご相談ください',
    FAILED: 'メールを配信できませんでした',
    NO_ADDRESS: 'メール未送信: サインインにメールアドレスがありません',
  },
  markReadLabel: '{pact} の「{title}」を既読にする',
  markRead: '既読にする',
  openLabel: '{pact} の「{title}」を開く',
  open: '開く',
  pages: '通知のページ',
};
