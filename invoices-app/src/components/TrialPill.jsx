import { useEffect, useState } from 'react';
import { getTrial } from '../store';

// Riyeser: the licence pill, as in every Riyeser program (replaces "Free forever").
// Invoices is free for 90 days, then part of the Pro Tools plan; the licence is
// entered in Riyeser Central. Nothing is deleted when the trial ends.
export default function TrialPill({ className = '' }) {
  const [t, setT] = useState(null);
  useEffect(() => {
    let live = true;
    getTrial().then(r => { if (live && r && typeof r.daysLeft === 'number') setT(r); }).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!t || t.licensed) return null;
  const ended = t.daysLeft <= 0;
  const soon = !ended && t.daysLeft <= 14;
  const text = ended ? 'Free trial ended' : `Free trial · ${t.daysLeft} day${t.daysLeft === 1 ? '' : 's'} left`;
  return (
    <span className={`lic-pill${soon ? ' soon' : ''}${ended ? ' end' : ''} ${className}`}
      title={`Riyeser Invoices is free for ${t.limit} days, then part of the Pro Tools plan. Enter a licence in Riyeser Central.`}>
      {text}
    </span>
  );
}
