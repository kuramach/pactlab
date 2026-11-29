import type { Localized } from '@pactlab/ui';
import type { suggestions as source } from '../en/suggestions';

/** パクトへの提案(T-172i): 機械翻訳。ネイティブによる確認待ち。 */
export const suggestions: Localized<typeof source> = {
  outcomes: {
    'ok-approved': '承認しました。パクトに反映されました。',
    'ok-rejected': '却下しました。アプリにはメモが表示されます。',
    failed: '実行できませんでした。理由は下の提案に表示されています。何も変更されていません。',
    'already-decided': 'すでに他の人が判断しています。',
    'invalid-note': 'メモは 2,000 文字以内にしてください。',
    forbidden: '御社の役割では、このパクトの提案を判断できません。',
  },
  status: { PENDING: '判断待ち', FAILED: '未実行', APPROVED: '承認済み', REJECTED: '却下', WITHDRAWN: '取り下げ' },
  levers: { PRICE_REDUCTION: '価格減額', REMEDIATION_COST: '是正コスト', ESCROW: 'エスクロー', INDEMNITY: '補償' },
  title: '連携アプリからの提案',
  intro: '連携した AI アプリ(Claude など)は、所見に対する条件や、ドキュメントの依頼を提案できます。ここで誰かが承認するまでパクトは変わらず、金額は常に Pactlab が算出し、アプリが決めることはありません。',
  empty: {
    title: '判断待ちはありません',
    connectable: '連携アプリがこのパクトで何かを提案すると、承認または却下するためにここに表示されます。',
    off: '御社の組織では、連携アプリは無効になっています。',
  },
  waitingAria: '判断待ち',
  decided: '判断済み',
  pagerLabel: '提案のページ',
  summary: {
    unreadable: '読み取れなくなった提案',
    term: '{finding} の{lever}',
    request: '相手方に {items} を依頼',
  },
  card: {
    from: '{client} から · {when} UTC',
    termLead: '承認すると、条件案に{lever} {amount} が追加されます。これは所見の価格付きリスクの中央値です。{link}',
    openFinding: '所見を開く',
    notPriced: 'この所見は承認済みの価格付きリスクではなくなったため、却下のみ可能です。',
    requestLead: '承認すると、相手方に次の依頼が送信されます: {items}。',
    note: 'メモ: {note}',
    reasoning: 'アプリの理由: ',
    noteToApp: 'アプリへのメモ(任意)',
    tryAgain: '再試行',
    approve: '承認',
    reject: '却下',
  },
};
