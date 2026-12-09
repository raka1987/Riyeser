// Riyeser Invoices online (riyeser.com/invoices): log in with the Riyeser account, pick the business, then the same
// screens as the Windows program, answered from the browser's copy (backend.mjs) and kept in step with the PC.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CloudBackend } from './backend.mjs';
import { DataProvider } from '../data.jsx';
import App from '../app.jsx';

const backend = new CloudBackend();
globalThis.riyeserBackend = backend;
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});

// With onSubmit the card is a form, so Enter (or Go on a phone's keyboard) does what its main button does.
function Shell({ children, onSubmit }) {
  const inner = <><img src="./assets/riyeser-wordmark.svg" alt="Riyeser" width="120" height="37" /><h1>Invoices</h1>{children}</>;
  return <div className="cloud-gate">{onSubmit
    ? <form className="cloud-card" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>{inner}</form>
    : <div className="cloud-card">{inner}</div>}</div>;
}

function Gate() {
  // Opened from My Apps on riyeser.com/account (?ws=the business): already logged in there, so straight into that business.
  const [wantWs] = useState(() => { const w = new URLSearchParams(location.search).get('ws'); if (w) history.replaceState(null, '', location.pathname + location.hash); return w; });
  const [stage, setStage] = useState(() => (!backend.online.signedIn() ? 'signin' : backend.ws && (!wantWs || backend.ws.id === wantWs) ? 'opening' : 'pick'));
  useEffect(() => { backend.forgetIfSignedOut().catch(() => {}); }, []);   // the browser was closed: no business copy left behind
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [remember, setRemember] = useState(false); const [code, setCode] = useState('');
  const [list, setList] = useState(null); const [bizName, setBizName] = useState(''); const [yourName, setYourName] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(e.message); } setBusy(false); };
  useEffect(() => backend.onChange(() => { if (!backend.online.signedIn()) setStage('signin'); else if (!backend.ws) { setList(null); setStage('pick'); } }), []);
  useEffect(() => {
    if (stage === 'pick' && !list) run(async () => {
      const l = await backend.request('online/businesses', { method: 'POST' });
      const hit = wantWs && (l || []).find((b) => String(b.id) === wantWs && !b.pending);
      if (hit) { if (backend.ws && backend.ws.id !== String(hit.id)) await backend.leaveBusiness(); backend.ws = { id: String(hit.id), name: hit.name }; setStage('opening'); } else setList(l);
    });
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
  if (stage === 'code') return <Shell onSubmit={() => { if (!busy && code.replace(/\D/g, '').length >= 6) run(async () => { await backend.request('online/code', { method: 'POST', body: { code } }); setStage('pick'); }); }}>
    <p>Enter the 6-digit code from your authenticator app.</p>
    <input className="in" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} autoFocus aria-label="Code" />
    {err && <div className="notice warn">{err}</div>}
    <button type="submit" className="btn pri" disabled={busy || code.replace(/\D/g, '').length < 6}>Continue</button>
  </Shell>;
  if (stage === 'signup') return <Shell onSubmit={() => { if (!busy && email && password.length >= 8) run(async () => {
    const r = await backend.request('online/signup', { method: 'POST', body: { email, password } }); setPassword('');
    if (r.confirm) setStage('confirm'); else setStage('pick');
  }); }}>
    <p className="muted">Make a free Riyeser account. Use the email you were invited with, if someone added you.</p>
    <label className="field"><span>Email</span><input className="in" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
    <label className="field"><span>Password (8 or more characters)</span><input className="in" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
    {err && <div className="notice warn">{err}</div>}
    <button type="submit" className="btn pri" disabled={busy || !email || password.length < 8}>Make my account</button>
    <button type="button" className="linkbtn small" onClick={() => setStage('signin')}>I have an account: log in</button>
  </Shell>;
  if (stage === 'create') return <Shell>
    <p>Make a new business</p>
    <label className="field"><span>Business name</span><input className="in" value={bizName} onChange={(e) => setBizName(e.target.value)} autoFocus /></label>
    <label className="field"><span>Your name</span><input className="in" autoComplete="name" value={yourName} onChange={(e) => setYourName(e.target.value)} /></label>
    {err && <div className="notice warn">{err}</div>}
    <button type="button" className="btn pri" disabled={busy || !bizName.trim()} onClick={() => run(async () => {
      const b = await backend.request('online/create', { method: 'POST', body: { name: bizName, yourName } });
      backend.ws = { id: b.id, name: b.name }; setStage('opening');
    })}>Make it</button>
    <button type="button" className="linkbtn small" onClick={() => setStage('pick')}>Back</button>
  </Shell>;
  if (stage === 'confirm') return <Shell>
    <p>We&apos;ve sent an email to <b>{email}</b>. Open it and confirm your address, then log in here.</p>
    <button type="button" className="btn pri" onClick={() => setStage('signin')}>Log in</button>
  </Shell>;
  if (stage === 'pick') return <Shell>
    <p>Which business?</p>
    {!list ? <p className="muted">Looking…</p> : list.length === 0
      ? <p className="muted">This account isn&apos;t in a business yet. If someone is adding you, ask them to invite this email. Or make your own:</p>
      : list.map((b) => <button key={b.id} type="button" className="btn" style={{ justifyContent: 'space-between' }} disabled={busy}
        onClick={() => run(async () => {
          if (b.pending) await backend.request('online/accept', { method: 'POST', body: { ws: b.id } });
          backend.ws = { id: b.id, name: b.name }; setStage('opening');
        })}><b>{b.name}</b><span className="muted small">{b.pending ? `Invited as ${b.role} · Join` : b.role}</span></button>)}
    {err && <div className="notice warn">{err}</div>}
    {list && <button type="button" className="btn" onClick={() => setStage('create')}>+ Make a new business</button>}
    <button type="button" className="linkbtn small" onClick={() => run(async () => { await backend.signOut(); setStage('signin'); })}>Log out</button>
  </Shell>;
  return <Shell onSubmit={() => { if (!busy && email && password) run(async () => {
    const r = await backend.request('online/signin', { method: 'POST', body: { email, password, remember } }); setPassword('');
    setStage(r.needCode ? 'code' : 'pick');
  }); }}>
    <p className="muted">Log in with your Riyeser account: the same one as riyeser.com.</p>
    <label className="field"><span>Email</span><input className="in" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
    <label className="field"><span>Password</span><input className="in" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
    <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> <span>Keep me logged in on this device for 30 days</span></label>
    <p className="muted small">Leave this off on a shared computer: you&apos;ll be logged out when the browser closes.</p>
    {err && <div className="notice warn">{err}</div>}
    <button type="submit" className="btn pri" disabled={busy || !email || !password}>{busy ? 'Logging in…' : 'Log in'}</button>
    <p className="muted small">No account? <button type="button" className="linkbtn small" onClick={() => setStage('signup')}>Make one free</button></p>
  </Shell>;
}

createRoot(document.getElementById('root')).render(<Gate />);
