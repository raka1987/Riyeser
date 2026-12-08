// Riyeser Invoices - Settings -> Online access: sign in with the Riyeser account, pick the business, and keep this
// PC in step with riyeser.com/invoices (web and phone).
import { useEffect, useState } from 'react';
import Icon from './icons.jsx';
import { Field, Input } from './ui.jsx';
import { api, toast, useData } from '../data.jsx';

const ago = (iso) => { if (!iso) return 'not yet'; const s = Math.round((Date.now() - Date.parse(iso)) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : new Date(iso).toLocaleString(); };

export default function OnlineSettings() {
  const { load } = useData();
  const [st, setSt] = useState(null);
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [code, setCode] = useState('');
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const [want, setWant] = useState(false);   // the PC: switched on here but not signed in yet
  const refresh = () => api('online').then(setSt).catch(() => {});
  useEffect(() => { refresh(); const t = setInterval(refresh, 5000); return () => clearInterval(t); }, []);
  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { toast(e.message, 'bad'); } setBusy(false); };
  if (!st) return <p className="muted">Checking…</p>;
  // On the PC, online is a switch, off unless turned on: while off, nothing about online shows.
  const using = st.cloud || st.on || st.signedIn || st.needCode || want;
  const toggle = !st.cloud && (
    <label className="card pad" style={{ display: 'flex', gap: 12, alignItems: 'flex-start', boxShadow: 'none', cursor: 'pointer' }}>
      <input type="checkbox" style={{ width: 20, height: 20, marginTop: 2 }} checked={using} disabled={busy}
        onChange={(e) => {
          if (e.target.checked) { setWant(true); return; }
          setWant(false);
          run(async () => { if (st.on) await api('online/off', { method: 'POST' }); setSt(await api('online/signout', { method: 'POST' })); });
        }} />
      <span><b>Use Riyeser Invoices online (web and phone)</b><br /><span className="muted small">Off: this PC works on its own, as it always has. On: sign in with your Riyeser account and this business is also at riyeser.com/invoices, on your phone or any browser.</span></span>
    </label>
  );
  if (!using) return <><h2 style={{ fontSize: 17 }}>Online access</h2>{toggle}</>;

  return (
    <>
      <h2 style={{ fontSize: 17 }}>Online access</h2>
      {toggle}
      {st.cloud ? <p className="muted" style={{ margin: 0 }}>You&apos;re using Riyeser Invoices online. It stays in step with Riyeser Invoices on the office PC.</p> : <p className="muted" style={{ margin: 0 }}>Keep this business in step with Riyeser online, so you can use it on your phone or any browser at <b>riyeser.com/invoices</b>. This PC stays the main copy and still works offline: changes wait and go when the internet is back.</p>}

      {!st.signedIn && !st.needCode && <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12, boxShadow: 'none' }}>
        <b>Sign in with your Riyeser account</b>
        <div className="grid2">
          <Field label="Email"><Input type="email" value={email} onChange={setEmail} autoComplete="username" /></Field>
          <Field label="Password"><Input type="password" value={password} onChange={setPassword} autoComplete="current-password" /></Field>
        </div>
        <div className="row"><button type="button" className="btn pri" disabled={busy || !email || !password} onClick={() => run(async () => { const r = await api('online/signin', { method: 'POST', body: { email, password } }); setPassword(''); setSt(r); })}>Sign in</button>
          <a href="https://riyeser.com/link/" target="_blank" rel="noopener noreferrer" className="small">No account yet? Make one free</a></div>
        <p className="muted small" style={{ margin: 0 }}>Your password isn&apos;t kept on this PC; only the sign-in is remembered, so it stays signed in.</p>
      </div>}

      {st.needCode && <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12, boxShadow: 'none' }}>
        <b>Two-step sign-in</b>
        <Field label="The 6-digit code from your authenticator app"><Input value={code} onChange={setCode} inputMode="numeric" autoFocus /></Field>
        <div className="row"><button type="button" className="btn pri" disabled={busy || code.replace(/\D/g, '').length < 6} onClick={() => run(async () => { setSt(await api('online/code', { method: 'POST', body: { code } })); setCode(''); })}>Continue</button></div>
      </div>}

      {st.signedIn && <>
        <div className="row"><span>Signed in as <b>{st.email}</b></span><span className="spacer" />
          <button type="button" className="btn sm" onClick={() => run(async () => setSt(await api('online/signout', { method: 'POST' })))}>Sign out</button></div>

        {!st.on && <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10, boxShadow: 'none' }}>
          <b>Which business is this?</b>
          {st.central && <div className="row"><span>Riyeser Central has this PC linked to <b>{st.central.name || 'your business'}</b>.</span>
            <button type="button" className="btn pri" disabled={busy} onClick={() => run(async () => { setSt(await api('online/link', { method: 'POST', body: { workspaceId: st.central.id, workspaceName: st.central.name } })); toast('Syncing'); load(); })}>Keep in step with it</button></div>}
          {!list ? <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => run(async () => setList(await api('online/businesses', { method: 'POST' })))}>{st.central ? 'Pick another business' : 'Show my businesses'}</button>
            : list.length === 0 ? <p className="muted" style={{ margin: 0 }}>This account isn&apos;t in any business yet. Make one in Riyeser Central (or riyeser.com/link), then come back.</p>
              : <table className="list"><tbody>{list.map((b) => <tr key={b.id}><td><b>{b.name}</b> <span className="muted small">{b.role}</span></td>
                <td className="num"><button type="button" className="btn sm pri" disabled={busy} onClick={() => run(async () => { setSt(await api('online/link', { method: 'POST', body: { workspaceId: b.id, workspaceName: b.name } })); toast('Syncing'); load(); })}>Keep in step</button></td></tr>)}</tbody></table>}
          <p className="muted small" style={{ margin: 0 }}>The first sync sends everything in this business up. If the business online already has invoices (another PC or a phone), they come down and join yours.</p>
        </div>}

        {st.on && <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10, boxShadow: 'none' }}>
          <div className="row"><span className={`pill ${st.lastError ? 'overdue' : 'paid'}`}>{st.running ? 'Syncing…' : st.lastError ? 'Not synced' : st.cloud && !st.pcLink ? 'Saved online' : 'In step'}</span>
            <span>with <b>{st.workspaceName}</b> · last synced {ago(st.lastSync)}{st.waiting ? ` · ${st.waiting} change${st.waiting === 1 ? '' : 's'} waiting to go` : ''}</span></div>
          {st.lastError && <div className="notice warn"><Icon name="info" /><span>{st.lastError}</span></div>}
          <div className="row">
            <button type="button" className="btn pri" disabled={busy || st.running} onClick={() => run(async () => { const r = await api('online/sync', { method: 'POST' }); setSt(r); load(); toast(r.result?.error || 'Synced'); })}><Icon name="repeat" />Sync now</button>
            {!st.cloud && <a className="btn" href="https://riyeser.com/invoices/" target="_blank" rel="noopener noreferrer">Open on the web</a>}
            <span className="spacer" />
            {st.cloud ? <button type="button" className="btn" onClick={() => run(async () => setSt(await api('online/leave', { method: 'POST' })))}>Switch business</button>
              : <button type="button" className="btn danger" onClick={() => run(async () => setSt(await api('online/off', { method: 'POST' })))}>Stop syncing</button>}
          </div>
          {st.cloud ? <p className="muted small" style={{ margin: 0 }}>This browser keeps a copy so it opens quickly and works for a while without signal; changes go up when you&apos;re back online. Signing out removes the copy.</p>
            : <p className="muted small" style={{ margin: 0 }}>On your phone: open riyeser.com/invoices, sign in, then Share → Add to Home Screen (iPhone) or ⋮ → Install app (Android).</p>}
        </div>}

        {st.cloud && st.on && <label className="card pad" style={{ display: 'flex', gap: 12, alignItems: 'flex-start', boxShadow: 'none', cursor: 'pointer' }}>
          <input type="checkbox" style={{ width: 20, height: 20, marginTop: 2 }} checked={!!st.pcLink} disabled={busy}
            onChange={(e) => { const on = e.target.checked; run(async () => { await api('settings', { method: 'PUT', body: { pcLink: on } }); await load(); setSt(await api('online')); }); }} />
          <span><b>Use with Riyeser Invoices on a PC</b><br /><span className="muted small">Turn on if this business also runs Riyeser Invoices on a Windows PC: the app then shows whether it&apos;s in step with the PC. Leave off to use Riyeser Invoices online only. It turns on by itself when a PC links to this business.</span></span>
        </label>}

        {st.notices?.length > 0 && <div className="card pad" style={{ boxShadow: 'none' }}>
          <div className="row"><b>Changed in two places</b><span className="spacer" /><button type="button" className="btn sm" onClick={() => run(async () => setSt(await api('online/clear-notices', { method: 'POST' })))}>Clear</button></div>
          <p className="muted small">These were changed here and somewhere else before they synced. The later change was kept; the other version is saved online.</p>
          {st.notices.slice(0, 10).map((n, i) => <div key={i} className="small">{new Date(n.at).toLocaleString()} · {n.kind.replace(/s$/, '')} {n.id.slice(0, 8)} · {n.kept === 'yours' ? 'the other change was later' : "this PC's change was later"}</div>)}
        </div>}
      </>}
    </>
  );
}
