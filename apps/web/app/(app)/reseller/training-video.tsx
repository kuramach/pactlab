'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

const VIMEO_ORIGIN = 'https://player.vimeo.com';

/** The provider's privacy-enhanced player for a module (embed id only; the URL is never stored). */
export function embedSource(provider: 'VIMEO' | 'YOUTUBE', embedId: string): string | null {
  if (provider === 'YOUTUBE' && /^[A-Za-z0-9_-]{11}$/.test(embedId)) return `https://www.youtube-nocookie.com/embed/${embedId}`;
  if (provider === 'VIMEO' && /^[0-9]{1,12}$/.test(embedId)) return `${VIMEO_ORIGIN}/video/${embedId}?dnt=1`;
  return null;
}

/**
 * A module's video (T-191). Vimeo's player posts its events to the page: once it is ready we subscribe to
 * `finish`, and a finished video marks the module watched. YouTube's embed sends nothing without its script,
 * so the manual "Mark as watched" beside every player is the fallback for it (and for any missed event).
 */
export function TrainingVideo({ provider, embedId, title, onFinished }: { provider: 'VIMEO' | 'YOUTUBE'; embedId: string; title: string; onFinished: () => Promise<void> }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const router = useRouter();
  const source = embedSource(provider, embedId);
  useEffect(() => {
    if (provider !== 'VIMEO') return;
    let done = false;
    const listen = (event: MessageEvent) => {
      if (event.origin !== VIMEO_ORIGIN || event.source !== frame.current?.contentWindow) return;
      let data: unknown = event.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      const name = (data as { event?: unknown } | null)?.event;
      if (name === 'ready') frame.current?.contentWindow?.postMessage(JSON.stringify({ method: 'addEventListener', value: 'finish' }), VIMEO_ORIGIN);
      if (name === 'finish' && !done) {
        done = true;
        void onFinished().then(() => router.refresh());
      }
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [provider, onFinished, router]);
  if (!source) return null;
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-border">
      <iframe
        ref={frame}
        src={source}
        title={title}
        className="absolute inset-0 h-full w-full"
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
        allow="fullscreen; picture-in-picture"
      />
    </div>
  );
}
