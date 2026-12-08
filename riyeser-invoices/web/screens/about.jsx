// Riyeser Invoices - About.
import { useEffect, useState } from 'react';
import { PageBar } from '../app.jsx';
import { api } from '../data.jsx';

export default function About() {
  const [about, setAbout] = useState({});
  useEffect(() => { api('about').then(setAbout).catch(() => {}); }, []);
  return (
    <>
      <PageBar title="About" />
      <section className="card pad" style={{ maxWidth: 760, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <img src="/assets/riyeser-wordmark.svg" alt="Riyeser" width="130" height="40" />
        <h2 style={{ fontSize: 18 }}>Riyeser Invoices {about.version}</h2>
        <p style={{ margin: 0 }}>Quotes, invoices, payments, products, purchases and reports for small businesses. Part of Riyeser: Windows programs for small businesses. Your data stays on your own PC.</p>
        <p style={{ margin: 0 }}>Help and updates: <a href="https://riyeser.com" target="_blank" rel="noopener noreferrer">riyeser.com</a>. Riyeser Central keeps your Riyeser programs up to date and holds your licence.</p>
        <p className="muted small" style={{ margin: 0 }}>Your data folder: {about.data}</p>
        <p className="muted small" style={{ margin: 0 }}>© Riyeser. All rights reserved.</p>
      </section>
    </>
  );
}
