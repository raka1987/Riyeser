// Riyeser Invoices - About (shown in Settings -> About).
import { useEffect, useState } from 'react';
import { api } from '../data.jsx';
import { go } from '../app.jsx';

export function AboutBody() {
  const [about, setAbout] = useState({});
  useEffect(() => { api('about').then(setAbout).catch(() => {}); }, []);
  return (
    <>
      <img src="/assets/riyeser-wordmark.svg" alt="Riyeser" width="130" height="40" />
      <h2 style={{ fontSize: 18 }}>Riyeser Invoices {about.version}</h2>
      <p style={{ margin: 0 }}>Quotes, invoices, payments, products, purchases and reports for small businesses. Part of Riyeser: Windows programs for small businesses. Your data stays on your own PC.</p>
      <p style={{ margin: 0 }}>Help and updates: <a href="https://riyeser.com" target="_blank" rel="noopener noreferrer">riyeser.com</a>. Riyeser Central keeps your Riyeser programs up to date and holds your licence.</p>
      <p className="muted small" style={{ margin: 0 }}>Your data folder: {about.data}</p>
      <p className="muted small" style={{ margin: 0 }}>© Riyeser. All rights reserved.</p>
    </>
  );
}

// Old links to #/about open Settings -> About.
export default function About() {
  useEffect(() => { go('settings?section=about'); }, []);
  return null;
}
