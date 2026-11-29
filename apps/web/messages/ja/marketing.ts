import type { Localized } from '@pactlab/ui';
import type { marketing as source } from '../en/marketing';

/** マーケティング（T-088）：機械翻訳。ネイティブによる確認待ち。 */
export const marketing: Localized<typeof source> = {
  checkEmail: {
    back: 'ページに戻る',
    sent: { title: 'メールをご確認ください', body: 'アドレスが正しければ、ガイドをダウンロードするリンクを記載したメールをお送りしています。メールを開き、ボタンを押して確認してください。リンクの有効期間は7日間です。' },
    closed: { title: 'ガイドはまだ公開されていません', body: 'ガイドはまだお申し込みいただけません。何も保存されず、メールも送信されていません。' },
    retry: { title: 'メールを送信できませんでした', body: 'ガイドの送信中に問題が発生しました。数分後にもう一度お試しください。' },
    invalid: { title: 'フォームをご確認ください', body: 'メールアドレスまたはガイドを認識できませんでした。前のページに戻って、もう一度お試しください。' },
  },
  confirm: {
    title: '確認してダウンロード',
    body: 'ガイドをダウンロードするには、ご自身のメールアドレスであることを確認してください。',
    submit: '確認してダウンロード',
    readyTitle: 'ガイドの準備ができました',
    readyBody: '下からダウンロードしてください。このリンクはお申し込みから7日間有効です。',
    download: 'ガイドをダウンロード（PDF）',
    runAPact: 'パクトを試す',
    invalidTitle: 'このリンクは使用できなくなりました',
    invalidBody: '有効期限（7日間）が切れたか、新しいリンクに置き換えられた可能性があります。ウェブサイトでもう一度ガイドをお申し込みください。',
  },
  unsubscribe: {
    title: 'ガイドメールの配信停止',
    body: 'ガイドに続く短いメールシリーズを停止します。',
    submit: '配信を停止する',
    doneTitle: '配信を停止しました',
    doneBody: 'このアドレスにガイドメールが送信されることはなく、アドレスも保持しません。',
    invalidTitle: 'このリンクを認識できませんでした',
    invalidBody: '最新のメールにある配信停止リンクを使用するか、そのメールに返信してください。手作業で配信を停止します。',
  },
  leads: {
    title: 'リード',
    captureOn: 'ガイドの申し込み：オン',
    captureOff: 'ガイドの申し込み：オフ',
    nurtureOn: 'ナーチャリングメール：オン',
    nurtureOff: 'ナーチャリングメール：オフ',
    requested: '申し込み',
    confirmed: '確認済み',
    unsubscribed: '配信停止',
    export: '確認済みリードをエクスポート（CSV）',
    exportNote: 'エクスポートにはアドレスが含まれるため、監査ログに記録されます。パイプライン表に取り込んだら、ファイルを削除してください。',
    bySegment: '対象者別のリード',
    byMagnet: 'ガイド別のリード',
    byStep: '送信済みメール数別の購読中リード',
    audience: '対象者',
    guide: 'ガイド',
    emailsSent: '送信済みメール',
    leadsColumn: 'リード',
    none: '確認済みのリードはまだありません。',
    stepOf: '{step} / 5',
  },
};
