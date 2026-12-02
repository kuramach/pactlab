import { EN, type I18n } from '../../../../lib/i18n';
import { Notice } from '@pactlab/ui';

/** One-line result of the last action, carried in the `outcome` query parameter; the shared outcomes come from the catalog. */
export function OutcomeBanner({ outcome, messages, t = EN }: { outcome: string | undefined; messages: Readonly<Record<string, string>>; t?: I18n }) {
  if (!outcome) return null;
  const common: Readonly<Record<string, string>> = t.m.common.outcomes;
  const text = messages[outcome] ?? common[outcome];
  if (!text) return null;
  const ok = outcome.startsWith('ok');
  return <Notice tone={ok ? 'success' : 'error'}>{text}</Notice>;
}

