'use client';

import { ChatMark } from '@pactlab/ui/chat-mark';

/**
 * "Ask about Pactlab" (T-175): opens the help chat in a small window served by the app, where it answers from
 * these pages. The site itself stays static and calls nothing; the chat keeps nothing beyond the conversation.
 *
 * A round icon button in the page's corner (T-214 item 17), in the reader's language, so it never sits over
 * the text: the words show beside it only on screens wide enough (1600 px) for the margin to hold them.
 */
export function HelpLauncher({ assistantUrl, label }: { assistantUrl: string; label: string }) {
  const open = () => {
    const url = new URL(assistantUrl);
    url.searchParams.set('from', window.location.pathname);
    url.searchParams.set('lang', document.documentElement.lang || 'en');
    const opened = window.open(url.toString(), 'pactlab-help', 'popup,width=440,height=680');
    // A blocked popup: open it as a normal tab instead.
    if (!opened) window.location.assign(url.toString());
  };
  return (
    <button
      type="button"
      onClick={open}
      aria-label={label}
      title={label}
      className="fixed bottom-3 right-3 z-30 flex h-12 min-w-12 items-center justify-center gap-2 rounded-full bg-card p-2 text-sm font-semibold text-foreground shadow-lg ring-1 ring-foreground/20 hover:bg-mist focus:outline-none focus:ring-2 focus:ring-indigo min-[1600px]:pl-3 min-[1600px]:pr-4"
    >
      {/* Bottom-right button: the left-facing artwork looks into the page, toward the visitor (T-186). */}
      <ChatMark placement="right" className="h-8 w-8 shrink-0" />
      <span aria-hidden="true" className="hidden min-[1600px]:inline">
        {label}
      </span>
    </button>
  );
}
