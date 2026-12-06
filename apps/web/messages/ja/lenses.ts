import type { Localized } from '@pactlab/ui';
import type { lenses as source } from '../en/lenses';

/** パックのレンズ（T-218）：機械翻訳、ネイティブレビュー待ち。 */
export const lenses: Localized<typeof source> = {
  help: { appliesWhen: '対象となる場合', example: '例', evidenceAsked: '求める資料', whenOn: 'オンにすると', version: 'バージョン {version}' },
  on: 'オン',
  off: 'オフ',
  sources: {
    PLATFORM_DEFAULT: 'Pactlab の既定',
    ORG_DEFAULT: '組織の既定',
    PACT_CREATION: 'パクト開始時に選択',
    PACT_OVERRIDE: 'このパクトで変更',
  },
  pact: {
    title: 'レンズ',
    description: 'このパクトが該当しうるディール形態のための任意の分析です。オフのレンズは何も確認せず、何も求めません。既定は組織の基準で決まります。',
    defaultIs: '既定：{state}',
    setBy: '{name}（{date}）',
    reason: '理由：{reason}',
    reasonLabel: '変更する理由（お名前とともに記録されます）',
    switchOn: 'このパクトでオンにする',
    switchOff: 'このパクトでオフにする',
    readOnly: 'パクトを編集できる人だけがレンズを変更できます。',
    someone: '誰か',
  },
  org: {
    title: 'パックのレンズ',
    description: '企業の種類ごとに、組織の新しいパクトで既定でオンにするレンズです。各パクトでは理由を添えて変更できます。',
    adminOnly: '組織のオーナーまたは管理者だけがこの既定を変更できます。',
    turnOn: '既定でオン',
    turnOff: '既定でオフ',
    empty: '選べるレンズのある企業の種類はまだありません。',
  },
  wizard: {
    intro: '各レンズは一つのディール形態のための任意の確認項目です。組織の既定が選ばれています。あとでパクトのソースページからいつでも変更できます。',
    keepDefaults: 'わからない — 既定のままにする',
    defaultIs: '既定：{state}',
    review: 'レンズ',
    reviewNone: 'オンのレンズはありません：パックの基本の確認のみ。',
  },
  run: {
    title: 'この計算で使われたレンズ',
    none: 'レンズなし：パックの基本の確認のみ。',
    before: 'レンズの記録より前の計算です。',
  },
  ic: {
    title: '有効なレンズ',
    description: 'このパクトで行う任意の分析と、組織の基準と異なる場合の理由です。',
    none: 'オンのレンズはありません：パックの基本の確認のみ。',
  },
};
