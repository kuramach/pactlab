import type { LineAllowanceView } from '@pactlab/contracts';
import { Notice } from '@pactlab/ui';
import type { I18n } from '../../lib/i18n';

/**
 * Operator console → Health (T-182): LINE's monthly allowance. Past it, nothing more goes out on LINE;
 * email and the inbox still carry every alert. Counts only; no person or LINE id.
 */
export function LineAllowanceNotice({ t, status }: { t: I18n; status: LineAllowanceView }) {
  if (!status.configured) return null;
  const words = t.m.settings.lineAllowance;
  const values = { sent: t.number(status.sentThisMonth), cap: t.number(status.cap) };
  const provider = status.provider
    ? t.fill(words.provider, { used: t.number(status.provider.used), limit: status.provider.limit === null ? '' : t.fill(words.providerLimit, { limit: t.number(status.provider.limit) }) })
    : null;
  if (!status.reached) {
    return (
      <p className="text-sm" data-numeric>
        {t.fill(words.usage, values)} {provider}
      </p>
    );
  }
  return (
    <Notice tone="warning" title={words.reached}>
      <p data-numeric>
        {t.fill(words.reachedDetail, values)} {provider}
      </p>
    </Notice>
  );
}
