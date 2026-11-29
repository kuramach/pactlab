import type { Localized } from '@pactlab/ui';
import type { designSystem as source } from '../en/designSystem';

/** デザインシステムのページ(T-172d): 機械翻訳。ネイティブによるレビュー待ち。 */
export const designSystem: Localized<typeof source> = {
  home: 'ホーム',
  settings: '設定',
  title: 'デザインシステム',
  description: '@pactlab/ui の共有コンポーネント。',
  buttons: 'ボタン',
  primary: 'プライマリ',
  secondary: 'セカンダリ',
  outline: 'アウトライン',
  ghost: 'ゴースト',
  destructive: '破壊的',
  disabled: '無効',
  provenance: '出所バッジ',
  provenanceDescription: 'ソースのエビデンス、計算、モデルのドラフト、レビュー済みの判断は、決して同じ見た目になりません。',
  sourceEvidence: 'ソースのエビデンス',
  calculation: '決定論的な計算',
  modelDraft: 'モデルのドラフト',
  reviewed: '人がレビュー済み',
  blocked: 'ブロック',
  stepPanel: 'ステップパネル',
  stepPanelDescription: '項目を順に見ていく唯一の方法。ガイドツアーと新着情報に使います。2026-11-25 に承認。docs/ui-patterns.md を参照。',
  stepExample: 'ステップパネルの例',
  stepEyebrow: 'ツアー · 2/9',
  stepTitle: 'ステップのタイトル',
  back: '戻る',
  next: '次へ',
  stepBody: 'このステップが示す内容を、1〜2 文で。',
  emptyTitle: '空の状態',
  emptyDescription: '閲覧者が見ることを許された行がリストにないときに使います。',
};
