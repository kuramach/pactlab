import type { Localized } from '@pactlab/ui';
import type { evidence as source } from '../en/evidence';

/** パクトのエビデンスと系譜(T-172i): 機械翻訳。ネイティブによる確認待ち。 */
export const evidence: Localized<typeof source> = {
  title: 'エビデンス',
  intro: '正規化されたソースレコード。開くと、ソースシステムまでたどれます。',
  filter: {
    aria: 'エビデンスを絞り込む',
    type: '種類',
    allTypes: 'すべての種類',
    visibility: '公開範囲',
    any: '指定なし',
    buyerOnly: '買い手のみ',
    shared: '対象会社と共有',
    recordId: 'ソースレコード ID',
    apply: '適用',
  },
  empty: { title: 'エビデンスなし', description: 'これらの条件に一致するエビデンスはありません。接続から同期を実行して、ソースレコードを取り込んでください。' },
  table: { sourceRecord: 'ソースレコード', type: '種類', source: 'ソース', observed: '観測日', visibility: '公開範囲', sharedShort: '共有', trust: '信頼度' },
  lineage: {
    sourceRecordCrumb: 'ソースレコード {id}',
    sourceRecord: 'ソースレコード',
    synthetic: '合成フィクスチャ',
    live: 'ライブソース',
    title: '系譜',
    description: 'ソースシステムからこのエビデンスまで。',
    canonical: '正規レコード',
    canonicalDescription: '正規化されたフィールド。ソースの空欄は「なし」と表示し、補完はしません。',
    missing: 'なし',
    otherVersions: '他のバージョン',
    older: '古いバージョン',
    newer: '新しいバージョン',
    steps: { one: '{count} ステップ', other: '{count} ステップ' },
  },
};
