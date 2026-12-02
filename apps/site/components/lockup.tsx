import { TAGLINE } from '../lib/tagline';

/** Locked B2 flask and outlined wordmark, optionally paired with the tagline. */
export function Lockup({
  tone = 'onLight',
  size = 'md',
  withTagline = false,
  tagline = TAGLINE,
}: {
  tone?: 'onLight' | 'onDark';
  size?: 'md' | 'sm';
  withTagline?: boolean;
  /** The tagline in the page's language. */
  tagline?: string;
}) {
  const height = size === 'md' ? (withTagline ? 'h-8' : 'h-10') : 'h-5';
  const width = size === 'md' ? (withTagline ? 'w-[126px]' : 'w-[157px]') : 'w-[79px]';
  return (
    <span className="inline-flex min-w-0 items-center gap-3">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={`relative block ${width} ${height} overflow-hidden`}>
          <picture>
            {/* On a light surface the dark wordmark, which turns light when the device is dark (T-213h2). */}
            {tone === 'onLight' ? <source media="(prefers-color-scheme: dark)" srcSet="/brand/pactlab-logo-light.svg" /> : null}
            <img
              src={tone === 'onDark' ? '/brand/pactlab-logo-light.svg' : '/brand/pactlab-logo.svg'}
              alt="Pactlab"
              width={393}
              height={150}
              className="absolute left-0 top-[-25%] h-[150%] w-auto max-w-none"
            />
          </picture>
        </span>
        {withTagline ? (
          <span
            className={`text-[11px] font-semibold tracking-wide ${tone === 'onDark' ? 'text-white/70' : 'text-slate-text'}`}
          >
            {tagline}
          </span>
        ) : null}
      </span>
    </span>
  );
}
