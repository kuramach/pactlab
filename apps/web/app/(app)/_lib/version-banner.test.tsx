import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { en } from '../../../messages/en';
import { VersionNotice } from './version-banner';

const copy = en.notices.newVersion;

describe('the new-version banner (T-205)', () => {
  it('shows nothing while the release is the one the page loaded on', () => {
    expect(renderToStaticMarkup(<VersionNotice state="current" copy={copy} onRefresh={vi.fn()} />)).toBe('');
  });
  it('says a new version is ready, with a Refresh button and no reload of its own', () => {
    const onRefresh = vi.fn();
    const html = renderToStaticMarkup(<VersionNotice state="ready" copy={copy} onRefresh={onRefresh} />);
    expect(html).toContain('A new version of Pactlab is ready.');
    expect(html).toContain('>Refresh<');
    expect(html).toContain('role="status"');
    expect(onRefresh).not.toHaveBeenCalled();
  });
  it('after a stale Server Action, says Pactlab was updated: refresh', () => {
    const html = renderToStaticMarkup(<VersionNotice state="updated" copy={copy} onRefresh={vi.fn()} />);
    expect(html).toContain('Pactlab was updated');
    expect(html).toContain('Refresh');
  });
});
