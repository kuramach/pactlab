import type { Localized } from '@pactlab/ui';
import type { publicListing as source } from '../en/publicListing';

/** パクトの公開ページ(T-172c): 機械翻訳。ネイティブによるレビュー待ち。 */
export const publicListing: Localized<typeof source> = {
  errors: {
    details: 'お名前、会社名、有効なメールアドレス、関心の理由を入力し、フォーム下の注記に同意してください。',
    unavailable: '確認メールを送信できなかったため、リクエストは送信されていません。数分後にもう一度お試しください。',
  },
  intents: {
    STRATEGIC: '戦略的な理由で買収する企業',
    FINANCIAL: 'ファンドまたは財務的買い手',
    INDIVIDUAL: '個人の買い手',
    ADVISER: '買い手の代理を務めるアドバイザー',
  },
  form: {
    title: 'アクセスをリクエスト',
    description: '売り手が各リクエストを確認します。承認されると、NDA に署名して詳細をご覧いただけます。',
    name: 'お名前',
    firm: '会社名',
    email: '勤務先のメール',
    intent: 'ご立場',
    chooseOne: '選択してください',
    message: '売り手へのメッセージ(任意)',
    website: 'ウェブサイト',
    consent: 'リクエストの判断のため、売り手が私の名前、会社名、メール、メッセージを閲覧することに同意します。',
    submit: 'リクエストを送信',
  },
  brand: 'Pactlab',
  sent: {
    title: 'メールをご確認ください',
    description: 'アドレスを確認するためのリンクを送信しました。確認すると、リクエストが売り手に届きます。売り手が各リクエストを確認し、承認された場合は、NDA の署名と追加情報の閲覧への招待が届きます。',
  },
  confirm: {
    pageTitle: 'リクエストの確認 — Pactlab',
    sentTitle: 'リクエストを売り手に送信しました',
    sentDescription: '売り手が各リクエストを確認します。承認された場合は、NDA の署名と詳細の閲覧への招待がメールで届きます。',
    invalidTitle: 'このリンクは使えなくなりました',
    invalidDescription: 'すでに使用されたか、期限切れの可能性があります(リンクの有効期間は 7 日間)。ディールのページをもう一度開いて、新しいリクエストを送信してください。',
    title: 'リクエストの確認',
    description: 'ご自身のメールアドレスであることを確認してください。確認後、リクエストが売り手に送られます。',
    submit: 'リクエストを確認する',
  },
  preview: {
    pageTitle: 'プレビュー — Pactlab',
    nothing: 'まだプレビューできるものがありません。',
    backToPage: '公開ページに戻る',
    published: 'プレビュー — 現在、訪問者に表示されている内容です。',
    notPublished: 'プレビュー — 未公開のため、訪問者にはまだ表示されません。',
    backToEditing: '編集に戻る',
  },
  teaser: {
    label: 'ディールのティーザー',
    pictures: '写真と動画',
    morePictures: 'その他の写真',
    pictureOf: '事業の写真',
    video: '動画',
    from: '{amount} から',
    forSale: '売却中',
    confidential: '秘密保持の売却',
    sector: '業種',
    region: '地域',
    size: '規模',
    asking: '希望価格',
    property: '不動産',
    source: 'ソース: {sources}。',
    highlights: 'ハイライト',
  },
};
