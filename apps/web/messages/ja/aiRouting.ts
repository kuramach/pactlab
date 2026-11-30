import type { Localized } from '@pactlab/ui';
import type { aiRouting as source } from '../en/aiRouting';

/** AI ルーティング図(T-172c): 機械翻訳。ネイティブによるレビュー待ち。 */
export const aiRouting: Localized<typeof source> = {
  model: 'モデル',
  lanesLabel: 'モデル(優先順)',
  legend: '凡例',
  reset: 'レイアウトをリセット',
  diagram: 'AI ルーティング図',
  claudeBehind: 'すべてのチェーンの背後にある Claude',
  notOnAllowList: '許可リストにありません',
  pactlabDefault: 'Pactlab の既定',
  registryDefault: 'レジストリのチェーン(既定)',
  configuredDefault: '設定済みの既定',
  help: 'ボックスをドラッグして線をたどれます。取り消し線のモデルは現在使えません。理由はポインターを重ねると表示されます。',
  editable: 'モデルを変更するとすぐに保存され、1 分以内に反映されます。',
  readOnly: 'モデルを変更できるのは、組織のオーナーと管理者のみです。',
};
