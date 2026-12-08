// Riyeser Invoices - Settings -> Users: who can use this business, their roles, and the plan.
//   Individual: 1 user, US$10/month. Team: up to 5 users, US$20/month, and US$5/month for each user over 5.
//   Accountants are free and not counted.
import { useState } from 'react';
import Icon from './icons.jsx';
import { Field, Input } from './ui.jsx';
import { api, toast, useData } from '../data.jsx';
import { ROLES, PLANS, planLimit, planPrice } from '../../shared/roles.mjs';
import { go } from '../app.jsx';

const usd = (n) => `US$${Number(n).toFixed(0)}`;

export default function UsersSettings() {
  const { online: st, setOnline, settings } = useData();
  const [email, setEmail] = useState(''); const [name, setName] = useState(''); const [role, setRole] = useState('staff');
  const [busy, setBusy] = useState(false);
  const call = async (c, args = {}, done) => {
    setBusy(true);
    try { setOnline(await api('online/team', { method: 'POST', body: { call: c, args } })); if (done) done(); }
    catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };

  if (!st?.on) {
    return (
      <>
        <h2 style={{ fontSize: 17 }}>Users</h2>
        <p className="muted" style={{ margin: 0 }}>Each person who uses Riyeser Invoices signs in with their own Riyeser account, so you can see who did what and choose what they can do. Turn on Online access first: users are kept with your business online.</p>
        <div><button type="button" className="btn pri" onClick={() => go('settings?section=online')}>Online access</button></div>
      </>
    );
  }
  const t = st.team;
  if (!t) {
    return <><h2 style={{ fontSize: 17 }}>Users</h2><p className="muted">Getting your users…</p>
      <div><button type="button" className="btn" disabled={busy} onClick={() => call('inv_team')}>Try again</button></div></>;
  }
  const owner = t.me?.role === 'owner' && (!st.pick || st.me?.role === 'owner');
  const p = t.plan || {}; const limit = Number(p.limit) || planLimit(p.plan, p.extra_users);
  const full = p.used >= limit;
  const invite = () => call('inv_invite', { email, name, role }, () => {
    const body = `Hi${name ? ` ${name}` : ''},\n\nYou've been added to ${settings.business?.name || 'our business'} in Riyeser Invoices.\n\n1. Go to https://riyeser.com/invoices\n2. Sign in with this email (${email}), or make a free Riyeser account with it\n3. Choose ${settings.business?.name || 'the business'} and tap Join\n\nOn a PC, install Riyeser Invoices and use Settings > Online access to sign in.\n`;
    window.open(`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent('You can now use Riyeser Invoices')}&body=${encodeURIComponent(body)}`, '_blank');
    setEmail(''); setName(''); toast('Invited');
  });

  return (
    <>
      <h2 style={{ fontSize: 17 }}>Users</h2>
      <p className="muted" style={{ margin: 0 }}>Each person signs in with their own Riyeser account, on a PC, the web or their phone. Their role decides what they can do.</p>

      <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10, boxShadow: 'none' }}>
        <div className="row"><b>Plan</b><span className="spacer" /><span className="muted small">{p.used} of {limit} user{limit === 1 ? '' : 's'} · accountants free</span></div>
        <div className="grid2">
          {Object.entries(PLANS).map(([k, x]) => (
            <button key={k} type="button" disabled={!owner || busy || p.plan === k} className={`plan-card ${p.plan === k ? 'on' : ''}`}
              onClick={() => call('inv_set_plan', { plan: k, extra_users: 0 })}>
              <b>{x.label}</b><span className="price">{usd(x.price)}<small>/month</small></span>
              <span className="muted small">{k === 'individual' ? '1 user' : `Up to 5 users, then ${usd(x.extraPrice)}/month each`}</span>
              {p.plan === k && <span className="pill paid" style={{ alignSelf: 'flex-start' }}>Your plan</span>}
            </button>))}
        </div>
        {p.plan === 'team' && <div className="row">
          <span>Extra users: <b>{p.extra_users || 0}</b> <span className="muted small">({usd(5)}/month each)</span></span>
          <span className="spacer" />
          {owner && <>
            <button type="button" className="btn sm" disabled={busy || !p.extra_users} onClick={() => call('inv_set_plan', { plan: 'team', extra_users: (p.extra_users || 0) - 1 })}>− Remove one</button>
            <button type="button" className="btn sm" disabled={busy} onClick={() => call('inv_set_plan', { plan: 'team', extra_users: (p.extra_users || 0) + 1 })}><Icon name="plus" size={14} />Add one</button>
          </>}
        </div>}
        <div className="row"><span>Total</span><span className="spacer" /><b>{usd(p.monthly_usd ?? planPrice(p.plan, p.extra_users))} / month</b></div>
        <p className="muted small" style={{ margin: 0 }}>Free while Riyeser Invoices online is being tested. Plan changes are recorded and billing starts once payments are switched on.</p>
      </div>

      <table className="list">
        <thead><tr><th>Person</th><th>Role</th><th /></tr></thead>
        <tbody>
          {(t.users || []).map((u) => (
            <tr key={u.id}>
              <td><b>{u.name || u.email}</b>{u.id === t.me?.id && <span className="muted small"> (you)</span>}<div className="muted small">{u.email}</div></td>
              <td>{owner ? <select className="in" value={u.role} disabled={busy} onChange={(e) => call('inv_set_user', { person: u.id, role: e.target.value })} aria-label={`Role for ${u.name || u.email}`}>
                {Object.entries(ROLES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</select> : ROLES[u.role]?.label}</td>
              <td className="num">{owner && !st.cloud && st.users?.find((x) => x.id === u.id)?.hasPin && <button type="button" className="btn sm" disabled={busy} title="They choose a new PIN next time they open Invoices on this PC"
                onClick={async () => { try { setOnline(await api('online/clear-pin', { method: 'POST', body: { userId: u.id } })); toast('PIN reset on this PC'); } catch (e) { toast(e.message, 'bad'); } }}>Reset PIN</button>}
                {owner && u.id !== t.me?.id && <button type="button" className="iconbtn" disabled={busy} aria-label={`Remove ${u.name || u.email}`} title="Remove"
                onClick={() => { if (window.confirm(`Remove ${u.name || u.email}? They won't be able to open this business any more.`)) call('inv_remove_user', { person: u.id }); }}><Icon name="trash" size={16} /></button>}</td>
            </tr>))}
          {(t.invites || []).map((i) => (
            <tr key={i.email}>
              <td><b>{i.name || i.email}</b> <span className="pill draft">Invited</span><div className="muted small">{i.email}</div></td>
              <td>{ROLES[i.role]?.label}</td>
              <td className="num">{owner && <button type="button" className="iconbtn" disabled={busy} aria-label={`Cancel the invitation to ${i.email}`} title="Cancel invitation" onClick={() => call('inv_cancel_invite', { email: i.email })}><Icon name="x" size={16} /></button>}</td>
            </tr>))}
        </tbody>
      </table>

      {owner && <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10, boxShadow: 'none' }}>
        <b>Add someone</b>
        <div className="grid3">
          <Field label="Their email"><Input type="email" value={email} onChange={setEmail} /></Field>
          <Field label="Name (optional)"><Input value={name} onChange={setName} /></Field>
          <Field label="Role"><select className="in" value={role} onChange={(e) => setRole(e.target.value)}>{Object.entries(ROLES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</select></Field>
        </div>
        <p className="muted small" style={{ margin: 0 }}>{ROLES[role].about}.</p>
        {full && role !== 'accountant' && <div className="notice warn"><Icon name="info" /><span>{p.plan === 'individual' ? 'Individual is for 1 user. Change to Team (US$20/month, up to 5 users) to add people.' : `All ${limit} users are used. Add one to the plan (US$5/month) first.`}</span></div>}
        <div className="row"><button type="button" className="btn pri" disabled={busy || !/^\S+@\S+\.\S+$/.test(email) || (full && role !== 'accountant')} onClick={invite}><Icon name="send" />Invite</button>
          <span className="muted small">They sign in at riyeser.com/invoices with this email (or make a free account with it) and join.</span></div>
      </div>}
      {!owner && <p className="muted small">Only the owner can add people or change the plan.</p>}
    </>
  );
}
