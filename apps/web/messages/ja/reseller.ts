import type { Localized } from '@pactlab/ui';
import type { reseller as source } from '../en/reseller';

/** パートナーポータル（T-093）：機械翻訳、ネイティブレビュー待ち。 */
export const reseller: Localized<typeof source> = {
  title: 'パートナーポータル',
  description: '顧客、手数料、支払いの状況です。表示されるのは取引情報のみで、顧客の案件や書類は一切表示されません。',
  notReseller: { title: 'こちらはパートナーポータルです', description: '承認された Pactlab パートナー専用です。パートナープログラムのページからお申し込みください。' },
  code: { title: 'コードとリンク', code: 'コード', link: '紹介リンク', revoked: 'このコードは無効化されています。', copy: 'コピー' },
  agreement: {
    title: 'プログラム契約',
    accept: '契約に同意する',
    accepted: '{date} に同意（{locale}）。',
    required: '支払いを接続するには契約に同意してください。',
    language: '言語',
  },
  balances: { title: '残高', inClearance: '確定待ち', payable: '支払可能', paid: '支払済み', empty: 'まだ手数料はありません。', negative: 'マイナス：支払済み手数料に対する返金は、次回の支払いから回収されます。' },
  payouts: {
    title: '支払い',
    connect: 'Stripe で支払いを接続',
    connected: '支払いが接続されています。',
    pending: '支払いを受け取るには Stripe での登録を完了してください。',
    refresh: '登録状況を確認',
    transfer: '{currency} の支払可能額を送金',
    none: 'まだ支払いはありません。',
    converted: '{amount} を {payout} として支払い（レート {rate}、{date}）',
    fixture: 'テストモード：この環境では Stripe Connect は有効になっていません。',
    finish: '登録を完了（テストモード）',
    refused: {
      PAYOUT_BELOW_MINIMUM: '支払可能額が最低支払額に達していません。',
      PAYOUT_NOTHING_PAYABLE: 'まだ支払可能な額はありません。',
      PAYOUT_NO_SELF_SERVE_MINIMUM: 'この通貨での支払いはチームと調整します。',
      CONNECT_NOT_READY: '先に支払いを接続してください。',
      PAYOUT_IN_PROGRESS: 'すでに支払いが進行中です。',
    },
  },
  customers: { title: '顧客', empty: 'まだ紐付けられた顧客はいません。', year: '{year}年目：{rate}%（{date} まで）', ended: '手数料終了', notYet: 'まだ支払いなし', selfDealing: '自社の組織：手数料なし', pager: '顧客ページ' },
  statement: { title: '明細 {period}', customer: '顧客', charge: '支払額', rate: '料率', amount: '手数料', state: '状態', empty: '今月の動きはありません。', kinds: { COMMISSION: '手数料', REVERSAL: '取消（返金）', CLAWBACK: '回収（支払後の返金）' }, states: { ACCRUED: '確定待ち', PAYABLE: '支払可能', PAID: '支払済み' } },
  registrations: { title: '案件登録', body: '見込み顧客を登録前に申請できます。承認されると、登録期間中はあなたに紐付けられます。', name: '見込み顧客', domain: 'メールのドメイン', note: 'メモ（任意）', submit: '登録する', empty: 'まだ登録はありません。', status: { PENDING: '審査中', APPROVED: '{date} まで承認', DENIED: '却下' } },
  strategic: '戦略パートナー',
  done: '完了しました。',
  claim: { title: 'パートナーポータルを開く', body: '申請したアドレスでサインインし、ポータルを開いてください。', open: 'ポータルを開く', failed: 'このリンクは使用済み、期限切れ、または別のアドレス宛てです。' },
  fixture: { title: 'Stripe Connect（テストモード）', body: 'ローカル実行とテストで Stripe の登録の代わりとなります。銀行情報は入力しません。' },
  customerCode: { title: 'パートナーコード', body: 'パートナー経由で Pactlab を利用する場合は、支払い前にコードを入力してください。', label: 'パートナーコード', submit: 'コードを適用', tagged: 'あなたの組織は {partner} 経由です。', discount: '初年度の割引は決済時に反映されます。', outcomes: { TAGGED: 'パートナーコードを適用しました。', ALREADY_TAGGED: 'あなたの組織はすでにパートナーに紐付けられています。', SELF_DEALING: 'このコードは自社の組織のものです。割引は適用されません。', NONE: 'このコードは見つかりません。' } },
};
