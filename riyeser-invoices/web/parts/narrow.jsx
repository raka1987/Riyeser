// Riyeser Invoices - phone-sized screens (under 760px wide) get the phone layout: bottom tabs and card lists.
import { useEffect, useState } from 'react';

const Q = '(max-width: 760px)';
export const isNarrow = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(Q).matches;
export function useNarrow() {
  const [n, setN] = useState(isNarrow);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const m = window.matchMedia(Q); const f = () => setN(m.matches);
    m.addEventListener('change', f); return () => m.removeEventListener('change', f);
  }, []);
  return n;
}
