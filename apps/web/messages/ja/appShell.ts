import type { Localized } from '@pactlab/ui';
import type { appShell as source } from '../en/appShell';

/** アプリの枠組み(T-172d): 機械翻訳。ネイティブによるレビュー待ち。 */
export const appShell: Localized<typeof source> = {
  version: 'バージョン',
  product: 'Pactlab',
  error: {
    title: '問題が発生しました。',
    logged: '自動的に記録しました',
    reference: '参照番号',
    keepWorking: '。作業を続けるか、もう一度お試しください。',
    tryAgain: '再試行',
    tellUs: '何をしていたか教える',
    updatedTitle: 'Pactlab が更新されました。',
    updatedBody: 'このページは以前のバージョンで開かれたため、この操作を実行できませんでした。何も保存されていません。再読み込みしてから、もう一度お試しください。',
    refresh: '再読み込み',
  },
  helpMenu: { button: 'ヘルプとフィードバック', help: 'Pactlab の使い方を質問する', whatsNew: '新着情報', bug: 'バグを報告' },
  bugReporter: {
    button: '不具合を報告',
    buttonLogged: '不具合を報告(エラーが記録されました)',
    buttonLoggedHint: 'エラーが自動的に記録されました。クリックして詳細を追加してください。',
    sent: 'ありがとうございます — 報告 {reference} を送信しました',
    follow: '状況は「設定 → 送信した不具合」で確認できます。',
    close: '閉じる',
    titleError: '問題が発生しました — 詳しく教えてください',
    fields: { title: 'タイトル', whatHappened: '起きたこと', expected: '期待していたこと', severity: '重大度' },
    severity: { LOW: '低', MEDIUM: '中', HIGH: '高', BLOCKER: '作業不能 — 先に進めない' },
    attach: 'このページのスクリーンショットを添付',
    screenshotAlt: '添付されるページのスクリーンショット',
    screenshotNote: 'このアプリのページのみ。パスワード欄や非公開の値は含まれません。',
    noScreenshot: 'このページのスクリーンショットは撮れませんでした。報告にはあなたがいた場所が含まれます。',
    attached: '自動で添付: 表示中のページ、ブラウザ、アプリのバージョン、時刻。パスワードやトークンは含まれません。',
    sending: '送信中…',
    send: '報告を送信',
    cancel: 'キャンセル',
  },
};
