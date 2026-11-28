import type { Localized } from '@pactlab/ui';
import type { notices as source } from '../en/notices';

export const notices: Localized<typeof source> = {
  demo: {
    label: '共有デモ',
    title: '共有デモです。',
    body: '自由にお試しください。パクトも数値もすべて架空のもので、共有が終わるとデモはリセットされます。招待の送信、電子署名、請求、外部システムとの接続はここでは無効です。',
    blocked: 'この操作は Pactlab の外部に及ぶため、共有デモでは使えません。',
  },
  email: {
    label: 'メールアドレスを追加',
    ask: 'メールアドレスを追加すると、パクトで対応が必要なときに Pactlab からお知らせできます。',
    link: 'メールアドレスを追加',
  },
  brand: {
    label: 'Pactlab をブランド設定',
    ask: '会社のウェブサイトを追加すると、Pactlab がロゴ、色、フォントを提案します。チームと自社のサインインページに使われます。まず内容をご確認ください。',
    add: 'ウェブサイトを追加',
    skip: '今はしない',
  },
  featureCards: {
    title: '新機能',
    titleUnread: '新機能（未読 {count} 件）',
    position: '新機能 · {index} / {total}',
    back: '戻る',
    next: '次へ',
    dismissLabel: '閉じる: {title}',
    dismissHint: '閉じます。「新機能」アイコンからいつでも表示できます。',
    learnMore: '詳しく見る',
  },
};
