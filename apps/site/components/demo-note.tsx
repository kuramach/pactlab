'use client';

import { useEffect, useRef } from 'react';

/** What a link to the Book a demo form can ask about (`/demo?about=firm-pricing#book`). */
export type DemoAbout = 'firm-pricing';

/**
 * The Book a demo form's optional note (T-214g). A link that says what the visitor wants to talk about
 * (`?about=firm-pricing`, from the Pricing page's Firm and Enterprise card, T-215b) starts the note with it;
 * the visitor can change or clear it before sending.
 */
export function DemoNote({ className, about }: { className: string; about: Record<DemoAbout, string> }) {
  const note = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('about');
    const text = asked && Object.hasOwn(about, asked) ? about[asked as DemoAbout] : null;
    if (text && note.current && note.current.value === '') note.current.value = text;
  }, [about]);
  return <textarea ref={note} className={className} name="note" rows={3} maxLength={1000} />;
}
