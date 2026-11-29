import type { Localized } from '@pactlab/ui';
import type { sign as source } from '../en/sign';

/** 埋め込み署名(T-172i): 機械翻訳。ネイティブによる確認待ち。 */
export const sign: Localized<typeof source> = {
  reasons: {
    conflict: 'このエンベロープはすでに署名を受け付けていないか、まだあなたの番ではありません(買い手が先に署名します)。',
    forbidden: 'このエンベロープに署名できるのは、御社の側で指名された署名者のみです。',
    unavailable: '署名サービスに現在接続できません。何も失われていません。数分後にもう一度お試しください。',
  },
  notFound: { title: '見つかりません', description: 'パクトから署名を開いてください。' },
  failed: {
    title: '署名を開けませんでした',
    fallback: '署名セッションを開く際に問題が発生しました。何も署名されていません。戻ってもう一度お試しください。',
    loi: '意向表明書',
    closing: 'クロージング',
  },
  intro: '下で署名してください。完了するとパクトに戻り、署名済みのドキュメントとその証明書が保管されます。',
  leave: '署名せずに離れる',
  frameTitle: '署名セッション',
  returning: 'パクトに戻っています…',
  continue: '続ける',
};
