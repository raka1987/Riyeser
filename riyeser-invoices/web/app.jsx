// Riyeser Invoices - the frame: menu, top bar, and which screen is open.
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './parts/icons.jsx';
import { useData, api, Toasts, toast } from './data.jsx';
import Welcome from './screens/welcome.jsx';
import Dashboard from './screens/dashboard.jsx';
import Editor from './screens/editor.jsx';
import Clients from './screens/clients.jsx';
import Quotes from './screens/quotes.jsx';
import Receipts from './screens/receipts.jsx';
import Recurring, { makeDueInvoices } from './screens/recurring.jsx';
import Products from './screens/products.jsx';
import Purchases from './screens/purchases.jsx';
import Suppliers from './screens/suppliers.jsx';
import Expenses from './screens/expenses.jsx';
import CashBank from './screens/cash.jsx';
import Reports from './screens/reports.jsx';
import TaxReturns from './screens/tax.jsx';
import IncomeTax from './screens/incometax.jsx';
import About from './screens/about.jsx';
import Settings from './screens/settings.jsx';
import PhoneHome, { PhoneInvoices } from './screens/phone-home.jsx';
import { hiddenScreens } from '../shared/business.mjs';
import { roleHidden, ROLES } from '../shared/roles.mjs';
import { useNarrow } from './parts/narrow.jsx';
import { cloud } from './data.jsx';

// ---- Where we are: #/screen/id?query -------------------------------------------------
const parse = () => {
  const h = window.location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = h.split('?');
  const [screen = 'dashboard', id = ''] = path.split('/');
  return { screen: screen || 'dashboard', id, query: Object.fromEntries(new URLSearchParams(query)) };
};
export const go = (to) => { window.location.hash = `#/${to}`; };
const Route = createContext(parse());
export const useRoute = () => useContext(Route);

// Screens put their title and buttons into the top bar.
const Slot = createContext({ title: null, actions: null });
export function PageBar({ title, meta, children }) {
  const slot = useContext(Slot);
  if (!slot.title || !slot.actions) return null;
  return <>{createPortal(<><h1>{title}</h1>{meta && <span className="meta">{meta}</span>}</>, slot.title)}{children && createPortal(children, slot.actions)}</>;
}

const MENU = [
  { group: 'Sales', items: [['dashboard', 'Dashboard', 'home'], ['quotes', 'Quotes', 'file'], ['invoice/new', 'New Invoice', 'plus'], ['clients', 'Clients', 'users'], ['receipts', 'Receipts', 'receipt'], ['recurring', 'Recurring', 'repeat']] },
  { group: 'Stock & buying', items: [['products', 'Products', 'box'], ['purchases', 'Purchases', 'cart'], ['suppliers', 'Suppliers', 'truck']] },
  { group: 'Money & reports', items: [['expenses', 'Expenses', 'wallet'], ['cash', 'Cash & bank', 'bank'], ['reports', 'Reports', 'chart'], ['tax', 'Returns', 'book'], ['income-tax', 'Income Tax', 'calc']] },
];

function TrialPill() {
  const [t, setT] = useState(null);
  useEffect(() => { api('trial').then(setT).catch(() => {}); }, []);
  if (!t || t.licensed) return null;
  const ended = t.daysLeft <= 0; const soon = !ended && t.daysLeft <= 14;
  return <span className={`lic ${soon ? 'soon' : ''} ${ended ? 'end' : ''}`} title={`Riyeser Invoices is free for ${t.limit} days, then part of the Pro Tools plan. Enter a licence in Riyeser Central.`}>
    {ended ? 'Free trial ended' : `Free trial · ${t.daysLeft} day${t.daysLeft === 1 ? '' : 's'} left`}</span>;
}

// Hidden from the menu: what the business turned off (Settings -> Menu) and what this person's role doesn't use.
const hiddenFor = (d) => [...hiddenScreens(d.settings), ...roleHidden(d.online?.me?.role)];

// Online (riyeser.com/invoices): sign out of this browser. What changed here is sent first, because signing out
// clears this browser's copy; anything that still can't be sent (no internet) is only lost if the person says so.
async function signOut() {
  await api('online/sync', { method: 'POST' }).catch(() => null);
  const st = await api('online').catch(() => null);
  const n = st?.waiting || 0;
  if (n && !window.confirm(`${n} change${n === 1 ? ' hasn’t' : 's haven’t'} reached Riyeser online yet (check the internet connection). Sign out anyway and lose ${n === 1 ? 'it' : 'them'}?`)) return;
  await api('online/signout', { method: 'POST' });
}

function Side({ route, rail, setRail, taxName }) {
  const d = useData();
  const { docs } = d;
  const hidden = hiddenFor(d);
  const [shut, setShut] = useState(() => { try { return JSON.parse(localStorage.getItem('ri.menuShut') || '[]'); } catch { return []; } });
  const toggle = (g) => { const n = shut.includes(g) ? shut.filter((x) => x !== g) : [...shut, g]; setShut(n); try { localStorage.setItem('ri.menuShut', JSON.stringify(n)); } catch { /* */ } };
  const overdue = docs.some((d) => d.status === 'overdue');
  const openDoc = route.screen === 'invoice' && route.id !== 'new' ? docs.find((d) => d.id === route.id) : null;
  const newQuote = route.screen === 'invoice' && route.id === 'new' && route.query.type === 'quote';
  const active = (key) => (key === 'invoice/new' ? route.screen === 'invoice' && route.id === 'new' && !newQuote
    : key === 'quotes' ? route.screen === 'quotes' || newQuote || openDoc?.type === 'quote'
      : route.screen === key || (key === 'dashboard' && !!openDoc && openDoc.type !== 'quote'));
  const NavLink = ([key, label, icon]) => (
    <a key={key} href={`#/${key}`} className={`nav ${active(key) ? 'on' : ''}`} title={label}>
      <Icon name={icon} /><span>{key === 'tax' ? `${taxName} Returns` : label}</span>
      {key === 'dashboard' && overdue && <i className="dot" title="Overdue invoices" />}
    </a>
  );
  return (
    <aside className={`side ${rail ? 'rail' : ''}`} aria-label="Riyeser Invoices">
      <div className="row" style={{ gap: 0 }}>
        <img className="wm" src="assets/riyeser-wordmark.svg" alt="Riyeser" width="103" height="32" />
        <button type="button" className="collapse" onClick={() => setRail(!rail)} title={rail ? 'Open the menu' : 'Collapse the menu to icons'} aria-label={rail ? 'Open the menu' : 'Collapse the menu'}><Icon name="panel" /></button>
      </div>
      {MENU.filter((m) => m.items.some(([k]) => !hidden.includes(k))).map((m) => (
        <div key={m.group}>
          <button type="button" className={`group ${shut.includes(m.group) ? 'shut' : ''}`} onClick={() => toggle(m.group)} aria-expanded={!shut.includes(m.group)}>
            <span>{m.group}</span><Icon name="chevron" size={14} className="chev" />
          </button>
          {!shut.includes(m.group) && m.items.filter(([k]) => !hidden.includes(k)).map(NavLink)}
        </div>
      ))}
      <div className="bottom">
        {NavLink(['settings', 'Settings', 'gear'])}
        <a className="nav" href="https://riyeser.com/help/invoices" target="_blank" rel="noopener noreferrer" title="User Guide"><Icon name="help" /><span>User Guide</span></a>
        {cloud() && <button type="button" className="nav" onClick={signOut} title="Sign out"><Icon name="out" /><span>Sign out</span></button>}
      </div>
    </aside>
  );
}

function Search() {
  const { docs, customers = [], items = [] } = useData();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const k = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.getElementById('top-search')?.focus(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const s = q.toLowerCase().trim();
  const hits = !s ? [] : [
    ...docs.filter((d) => `${d.number} ${d.customer?.name || ''} ${d.reference || ''}`.toLowerCase().includes(s)).slice(0, 6).map((d) => ({ key: d.id, label: `${d.number} · ${d.customer?.name || ''}`, to: `invoice/${d.id}` })),
    ...customers.filter((c) => `${c.name} ${c.email || ''} ${c.phone || ''}`.toLowerCase().includes(s)).slice(0, 4).map((c) => ({ key: c.id, label: `Client · ${c.name}`, to: `clients/${c.id}` })),
    ...items.filter((i) => `${i.name} ${i.sku || ''} ${i.barcode || ''}`.toLowerCase().includes(s)).slice(0, 4).map((i) => ({ key: i.id, label: `Product · ${i.name}`, to: 'products' })),
    ...MENU.flatMap((m) => m.items).filter(([, l]) => l.toLowerCase().includes(s)).map(([k, l]) => ({ key: k, label: `Go to ${l}`, to: k })),
  ];
  return (
    <div className="rel">
      <label className="search"><Icon name="search" /><input id="top-search" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) { go(hits[0].to); setQ(''); setOpen(false); } }} placeholder="Search…" aria-label="Search" /><kbd>Ctrl K</kbd></label>
      {open && hits.length > 0 && <div className="picker" style={{ minWidth: 300 }}>{hits.map((h) => <button key={h.key} type="button" onMouseDown={(e) => { e.preventDefault(); go(h.to); setQ(''); setOpen(false); }}>{h.label}</button>)}</div>}
    </div>
  );
}

// ---- The Windows window: no title bar; the top banner moves the window and has its buttons ---------
const host = () => globalThis.chrome?.webview || null;
const tell = (win) => { try { host()?.postMessage({ win }); } catch { /* not in the Windows program */ } };
function WindowButtons() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    const h = host(); if (!h) return undefined;
    const f = (e) => { if (e.data && typeof e.data.maximized === 'boolean') setMax(e.data.maximized); };
    h.addEventListener('message', f); tell('state');
    return () => h.removeEventListener('message', f);
  }, []);
  if (!host()) return null;
  return (
    <div className="winctl">
      <button type="button" title="Minimise" aria-label="Minimise" onClick={() => tell('min')}><Icon name="winmin" size={16} /></button>
      <button type="button" title={max ? 'Restore down' : 'Maximise'} aria-label={max ? 'Restore down' : 'Maximise'} onClick={() => tell('max')}><Icon name={max ? 'winrestore' : 'winmax'} size={14} /></button>
      <button type="button" className="close" title="Close Riyeser Invoices" aria-label="Close" onClick={() => tell('close')}><Icon name="x" size={16} /></button>
    </div>
  );
}
// Press on an empty part of the banner and drag: the window moves (double-click: maximise / restore).
const onBanner = (e) => {
  if (!host() || e.button !== 0) return;
  if (e.target.closest('button, a, input, select, textarea, label, [role="button"], .lic, .search, .winctl')) return;
  e.preventDefault();
  tell(e.detail === 2 ? 'max' : 'drag');
};

// ---- Who's using this PC (more than one user): pick yourself, enter your PIN ----------------------
function WhoIsUsing() {
  const { online, setOnline, settings } = useData();
  const [who, setWho] = useState(null); const [pin, setPin] = useState(''); const [pin2, setPin2] = useState(''); const [err, setErr] = useState('');
  const go2 = async () => {
    setErr('');
    if (!who.hasPin && pin !== pin2) { setErr("The two PINs aren't the same."); return; }
    try { setOnline(await api('online/use', { method: 'POST', body: { userId: who.id, pin } })); } catch (e) { setErr(e.message); setPin(''); }
  };
  return (
    <div className="cloud-gate"><div className="cloud-card">
      <img src="assets/riyeser-wordmark.svg" alt="Riyeser" width="120" height="37" />
      <h1>Who&apos;s using Invoices?</h1>
      <p className="muted">{settings.business?.name}</p>
      {!who ? (online.users || []).map((u) => (
        <button key={u.id} type="button" className="btn" style={{ justifyContent: 'space-between' }} onClick={() => { setWho(u); setPin(''); setPin2(''); setErr(''); }}>
          <b>{u.name}</b><span className="muted small">{ROLES[u.role]?.label}</span></button>))
        : <form onSubmit={(e) => { e.preventDefault(); go2(); }} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <b>{who.name}</b>
          <label className="field"><span>{who.hasPin ? 'Your PIN' : 'Choose a PIN (4 to 8 numbers) for this PC'}</span>
            <input className="in" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))} autoFocus /></label>
          {!who.hasPin && <label className="field"><span>The same PIN again</span>
            <input className="in" type="password" inputMode="numeric" autoComplete="off" value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 8))} /></label>}
          {err && <div className="notice warn">{err}</div>}
          <button type="submit" className="btn pri" disabled={pin.length < 4}>Open</button>
          <button type="button" className="linkbtn small" onClick={() => setWho(null)}>Someone else</button>
          {who.hasPin && <span className="muted small">Forgot it? The owner can reset it in Settings → Users on this PC.</span>}
        </form>}
    </div></div>
  );
}
function UserChip() {
  const { online, setOnline } = useData();
  if (!online?.pick || !online?.me) return null;
  return <button type="button" className="btn sm" title="Switch user" onClick={async () => setOnline(await api('online/lock', { method: 'POST' }))}><Icon name="users" size={16} />{online.me.name}</button>;
}

function Bell() {
  const d = useData();
  const { docs } = d;
  const hidden = hiddenFor(d);
  const [open, setOpen] = useState(false);
  const overdue = docs.filter((d) => d.status === 'overdue');
  return (
    <div className="rel">
      <button type="button" className="iconbtn" onClick={() => setOpen((o) => !o)} aria-label="Notifications"><Icon name="bell" size={20} />{overdue.length > 0 && <span className="badge">{overdue.length}</span>}</button>
      {open && <div className="menu-pop" style={{ minWidth: 300 }}>
        {overdue.length ? overdue.slice(0, 8).map((d) => <button key={d.id} type="button" onClick={() => { setOpen(false); go(`invoice/${d.id}`); }}>{d.number} · {d.customer?.name} is overdue</button>)
          : <div className="muted" style={{ padding: 10 }}>Nothing needs you right now.</div>}
      </div>}
    </div>
  );
}

// ---- The phone layout: a top bar, the screen, and tabs along the bottom -------------------------
function Sheet({ title, onClose, children }) {
  return <div className="sheet-back" role="presentation" onClick={onClose}><div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}><div className="sheet-grab" /><b className="sheet-title">{title}</b>{children}</div></div>;
}
function SyncDot() {
  const { online } = useData();
  if (!online?.on) return null;
  const bad = !!online.lastError;
  const t = online.lastSync ? Math.max(0, Math.round((Date.now() - Date.parse(online.lastSync)) / 60000)) : null;
  if (online.noPcYet) return <span className="ph-sync bad"><i />Waiting for your PC</span>;
  const saved = online.cloud && !online.pcLink;   // online only: no PC to be "synced" with
  return <span className={`ph-sync ${bad ? 'bad' : ''}`}><i />{bad ? 'Not saved online yet · changes wait' : t === null ? (saved ? 'Saving…' : 'Syncing…') : `${saved ? 'Saved online' : 'Synced'} · ${t < 1 ? 'just now' : `${t} min ago`}`}</span>;
}
function PhoneFrame({ route, slots, setSlots, Screen, taxName, hidden }) {
  const [sheet, setSheet] = useState(null);
  useEffect(() => setSheet(null), [route]);
  const tab = route.screen === 'dashboard' ? 'home' : route.screen === 'quotes' || (route.screen === 'invoice' && route.query.type === 'quote') ? 'quotes' : route.screen === 'clients' ? 'clients' : 'more';
  const more = MENU.flatMap((m) => m.items).filter(([k]) => !['dashboard', 'quotes', 'invoice/new', 'clients'].includes(k) && !hidden.includes(k));
  const T = ({ k, to, label, icon }) => <a href={`#/${to}`} className={tab === k ? 'on' : ''}><Icon name={icon} size={22} />{label}</a>;
  return (
    <div className="phone">
      <header className="ph-top">
        <div className="ph-title"><div className="row" ref={(el) => { if (el && el !== slots.title) setSlots((s) => ({ ...s, title: el })); }} /><SyncDot /></div>
        <div className="ph-actions row" ref={(el) => { if (el && el !== slots.actions) setSlots((s) => ({ ...s, actions: el })); }} />
      </header>
      <main className="ph-body"><Screen key={`${route.screen}/${route.id}/${JSON.stringify(route.query)}`} query={route.query} /></main>
      <nav className="ph-tabs" aria-label="Riyeser Invoices">
        <T k="home" to="dashboard" label="Home" icon="home" />
        <T k="quotes" to="quotes" label="Quotes" icon="file" />
        <button type="button" className="plus" aria-label="New" onClick={() => setSheet('new')}><Icon name="plus" size={24} /></button>
        <T k="clients" to="clients" label="Clients" icon="users" />
        <button type="button" className={tab === 'more' ? 'on' : ''} onClick={() => setSheet('more')}><Icon name="menu" size={22} />More</button>
      </nav>
      {sheet === 'new' && <Sheet title="New" onClose={() => setSheet(null)}>
        {[['invoice/new', 'Invoice', 'receipt'], ['invoice/new?type=quote', 'Quote', 'file'], ['receipts?new=1', 'Payment received', 'money'], ['clients?new=1', 'Client', 'users'], ['expenses?new=1', 'Expense', 'wallet']].filter(([to]) => !hidden.includes(to.split('?')[0])).map(([to, l, i]) => <a key={to} className="sheet-item" href={`#/${to}`}><Icon name={i} />{l}</a>)}
      </Sheet>}
      {sheet === 'more' && <Sheet title="More" onClose={() => setSheet(null)}>
        <a className="sheet-item" href="#/invoices"><Icon name="receipt" />Invoices</a>
        {more.map(([k, l, i]) => <a key={k} className="sheet-item" href={`#/${k}`}><Icon name={i} />{k === 'tax' ? `${taxName} Returns` : l}</a>)}
        <a className="sheet-item" href="#/settings"><Icon name="gear" />Settings</a>
        <a className="sheet-item" href="https://riyeser.com/help/invoices" target="_blank" rel="noopener noreferrer"><Icon name="help" />User Guide</a>
        {cloud() && <button type="button" className="sheet-item" onClick={signOut}><Icon name="out" />Sign out</button>}
      </Sheet>}
    </div>
  );
}

const SCREENS = { dashboard: Dashboard, quotes: Quotes, invoice: Editor, clients: Clients, receipts: Receipts, recurring: Recurring, products: Products, purchases: Purchases, suppliers: Suppliers, expenses: Expenses, cash: CashBank, reports: Reports, tax: TaxReturns, 'income-tax': IncomeTax, about: About, settings: Settings, invoices: Dashboard };

const PHONE_SCREENS = { dashboard: PhoneHome, invoices: PhoneInvoices };

export default function App() {
  const data = useData();
  const narrow = useNarrow();
  let [route, setRoute] = useState(parse()); // eslint-disable-line prefer-const
  const [rail, setRailState] = useState(() => localStorage.getItem('ri.rail') === '1');
  const setRail = (v) => { setRailState(v); try { localStorage.setItem('ri.rail', v ? '1' : '0'); } catch { /* */ } };
  const [slots, setSlots] = useState({ title: null, actions: null });
  useEffect(() => { const f = () => { setRoute(parse()); window.scrollTo(0, 0); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  useEffect(() => { document.title = `${data.settings.business?.name || 'My Business'} - Riyeser Invoices`; }, [data.settings.business?.name]);
  // Recurring invoices set to "make automatically" are made once when the program opens.
  const ranRecurring = useRef(false);
  useEffect(() => {
    if (!data.ready || !data.settings.setupDone || ranRecurring.current || !data.recurring) return;
    ranRecurring.current = true;
    const auto = data.recurring.filter((t) => t.auto);
    if (!auto.length) return;
    makeDueInvoices({ ...data, recurring: auto }).then((n) => { if (n) toast(`${n} recurring invoice${n === 1 ? '' : 's'} made for today`); }).catch(() => {});
  }, [data.ready, data.settings.setupDone, data.recurring]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data.ready) return <div className="empty">Opening Riyeser Invoices…</div>;
  if (data.error) return <div className="empty"><b>Riyeser Invoices can&apos;t reach its data</b>{data.error}</div>;
  if (!data.settings.setupDone) return <><Welcome /><Toasts /></>;
  if (data.online?.pick && !data.online?.me) return <><WhoIsUsing /><Toasts /></>;
  // A screen this person's role doesn't use goes Home.
  if (roleHidden(data.online?.me?.role).includes(route.screen)) route = { ...route, screen: 'dashboard' };
  const Screen = (narrow && PHONE_SCREENS[route.screen]) || SCREENS[route.screen] || (narrow ? PhoneHome : Dashboard);
  if (narrow) {
    return (
      <Route.Provider value={route}><Slot.Provider value={slots}>
        <PhoneFrame route={route} slots={slots} setSlots={setSlots} Screen={Screen} taxName={data.taxName} hidden={hiddenFor(data)} />
        <Toasts />
      </Slot.Provider></Route.Provider>
    );
  }
  return (
    <Route.Provider value={route}>
      <Slot.Provider value={slots}>
        <div className="layout">
          <Side route={route} rail={rail} setRail={setRail} taxName={data.taxName} />
          <div className="main">
            <header className={`top ${host() ? 'framed' : ''}`} onMouseDown={onBanner}>
              <div className="row" ref={(el) => { if (el && el !== slots.title) setSlots((s) => ({ ...s, title: el })); }} />
              <div className="grow" />
              <div className="row" ref={(el) => { if (el && el !== slots.actions) setSlots((s) => ({ ...s, actions: el })); }} />
              <Search />
              <TrialPill />
              <UserChip />
              <Bell />
              <button type="button" className="iconbtn" onClick={() => go('settings')} aria-label="Settings" title="Settings"><Icon name="gear" size={20} /></button>
              <WindowButtons />
            </header>
            {data.online?.me?.role === 'accountant' && <div className="notice" style={{ margin: '12px 24px 0' }}><Icon name="info" /><span>View only: as the accountant you can see and export everything, but not change it.</span></div>}
            <main className="page"><Screen key={`${route.screen}/${route.id}/${JSON.stringify(route.query)}`} /></main>
          </div>
        </div>
        <Toasts />
      </Slot.Provider>
    </Route.Provider>
  );
}
