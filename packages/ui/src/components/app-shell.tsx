import type { ReactNode } from 'react';

/**
 * Application frame in the style of a financial dashboard (Stripe-like):
 * a fixed left sidebar for navigation, a sticky top bar for global actions
 * (start, settings, account) and a centered content column. The host app
 * supplies the sidebar and top bar so they can follow the current route.
 */
export function AppShell({
  sidebar,
  topbar,
  environmentLabel,
  environmentNote = 'Non-production environment:',
  children,
}: {
  sidebar: ReactNode;
  topbar: ReactNode;
  /** Shown as a persistent banner outside production. */
  environmentLabel?: string | undefined;
  /** The banner's words before the environment's name; the host passes the reader's language. */
  environmentNote?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-cloud text-foreground">
      {environmentLabel ? (
        <div role="note" className="bg-amber-400 px-4 py-1 text-center text-xs font-semibold text-amber-950">
          {environmentNote} {environmentLabel}
        </div>
      ) : null}
      <div className="flex flex-1">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-navy text-white lg:flex">
          {sidebar}
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 border-b border-foreground/10 bg-card/95 backdrop-blur">{topbar}</header>
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:px-10">{children}</main>
        </div>
      </div>
    </div>
  );
}
