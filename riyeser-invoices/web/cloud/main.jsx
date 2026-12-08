// Riyeser Invoices online (riyeser.com/invoices): sign in with the Riyeser account, pick the business, then the same
// screens as the Windows program, answered from the browser's copy (backend.mjs) and kept in step with the PC.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CloudBackend } from './backend.mjs';
import { DataProvider } from '../data.jsx';
import App from '../app.jsx';

const backend = new CloudBackend();
globalThis.riyeserBackend = backend;
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});

function Shell({ children }) {
  return <div className="cloud-gate"><div className="cloud-card"><img src="./assets/riyeser-wordmark.svg" alt="Riyeser" width="120" height="37" /><h1>Invoices</h1>{children}</div></div>;
}

function Gate() {
  const [stage, setStage] = useState(() => (!backend.online.signedIn() ? 'signin' : backend.ws ? 'opening' : 'pick'));
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [code, setCode] = useState('');
  const [list, setList] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(e.message); } setBusy(false); };
  useEffect(() => backend.onChange(() => { if (!backend.online.signedIn()) setStage('signin'); else if (!backend.ws) { setList(null); setStage('pick'); } }), []);
  useEffect(() => {
    if (stage === 'pick' && !list) run(async () => setList(await backend.request('online/businesses', { method: 'POST' })));
    if (stage === 'opening') run(async () => {
      await backend.openBusiness(backend.ws);
      const hadCopy = backend.co.list('documents').length || backend.co.list('customers').length;
      const first = backend.sync();
      if (!hadCopy) { const r = await first; if (r?.error && r.code === 'signin') { setStage('signin'); return; } }
      backend.startTimers(); setStage('open');
    });
  }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps

  if (stage === 'open') return <DataProvider><App /></DataProvider>;
  if (stage === 'opening') return <Shell><p className="muted">Getting your business{busy ? '…' : ''}</p>{err && <div className="notice warn">{err}</div>}</Shell>;
  if (stage === 'code') return <Shell>
    <p>Enter the 6-digit code from your authenticator app.</p>
    <input className="in" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} autoFocus aria-label="Code" />
    {err && <div className="notice warn">{err}</div>}
    <button type="button" className="btn pri" disabled={busy || code.replace(/\D/g, '').length < 6} onClick={() => run(async () => { await backend.request('online/code', { method: 'POST', body: { code } }); setStage('pick'); })}>Continue</button>
  </Shell>;
  if (stage === 'pick') return <Shell>
    <p>Which business?</p>
    {!list ? <p className="muted">Looking…</p> : list.length === 0
      ? <p className="muted">This account isn&apos;t in a business yet. Make one in Riyeser Central or at <a href="https://riyeser.com/link/">riyeser.com/link</a>, then turn on Online access in Riyeser Invoices on your PC (Settings → Online access).</p>
      : list.map((b) => <button key={b.id} type="button" className="btn" style={{ justifyContent: 'space-between' }} disabled={busy} onClick={() => { backend.ws = { id: b.id, name: b.name }; setStage('opening'); }}><b>{b.name}</b><span className="muted small">{b.role}</span></button>)}
    {err && <div className="notice warn">{err}</div>}
    <button type="button" className="linkbtn small" onClick={() => run(async () => { await backend.signOut(); setStage('signin'); })}>Sign out</button>
  </Shell>;
  return <Shell>
    <p className="muted">Sign in with your Riyeser account: the same one as Riyeser Central and Link.</p>
    <label className="field"><span>Email</span><input className="in" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
    <label className="field"><span>Password</span><input className="in" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.form?.requestSubmit?.(); }} /></label>
    {err && <div className="notice warn">{err}</div>}
    <button type="button" className="btn pri" disabled={busy || !email || !password} onClick={() => run(async () => {
      const r = await backend.request('online/signin', { method: 'POST', body: { email, password } }); setPassword('');
      setStage(r.needCode ? 'code' : 'pick');
    })}>{busy ? 'Signing in…' : 'Sign in'}</button>
    <p className="muted small">No account? <a href="https://riyeser.com/link/">Make one free</a>. Your business&apos;s invoices come from Riyeser Invoices on your PC, with Online access turned on.</p>
  </Shell>;
}

createRoot(document.getElementById('root')).render(<Gate />);
