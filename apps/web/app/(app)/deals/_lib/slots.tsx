import { Fragment, type ReactNode } from 'react';

/** Catalog prose with `{name}` slots filled by elements (a link, a glossary term), so a translation can move them with the words. */
export function Slots({ text, slots }: { text: string; slots: Readonly<Record<string, ReactNode>> }) {
  return (
    <>
      {text.split(/(\{\w+\})/g).map((part, index) => {
        const slot = /^\{(\w+)\}$/.exec(part)?.[1];
        return slot !== undefined && slot in slots ? <Fragment key={index}>{slots[slot]}</Fragment> : part;
      })}
    </>
  );
}
