'use client';

import { useEffect } from 'react';
import { pageForAnchor } from './legacy';

/** An old `/settings#brand`-style link lands on the page that card moved to (the anchor never reaches the server). */
export function LegacyAnchor() {
  useEffect(() => {
    const anchor = window.location.hash.slice(1);
    const page = anchor ? pageForAnchor(anchor) : null;
    if (page) window.location.replace(`${page}${window.location.search}#${anchor}`);
  }, []);
  return null;
}
