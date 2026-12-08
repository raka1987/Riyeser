// Riyeser Invoices - Settings: business, payments, invoices, look, menu, books and backups.
import { useEffect, useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar } from '../app.jsx';
import { useData, toast, api } from '../data.jsx';
import { cloud } from '../data.jsx';
import { Field, Input, NumberInput, Select, Text, Check, useConfirm } from '../parts/ui.jsx';
import BusinessFields, { BankFields } from '../parts/business-fields.jsx';
import { COUNTRIES, countryOf } from '../../shared/countries.mjs';
import { BUSINESS_TYPES, hiddenScreens } from '../../shared/business.mjs';
import { DEFAULT_PREFIX } from '../../shared/numbering.mjs';
import { taxIdProblem, formatAbn } from '../../shared/validate.mjs';
import { shortDate } from '../../shared/dates.mjs';
import { AboutBody } from './about.jsx';
import OnlineSettings from '../parts/online-settings.jsx';
import UsersSettings from '../parts/users-settings.jsx';
import { canSettings } from '../../shared/roles.mjs';
import { useRoute } from '../app.jsx';

const SECTIONS = [['business', 'Business'], ['payments', 'How you get paid'], ['invoices', 'Invoices & tax'], ['look', 'Look & printing'], ['menu', 'Menu'], ['books', 'Close the books'], ['backups', 'Backups'], ['online', 'Online access'], ['users', 'Users'], ['businesses', 'Your businesses'], ['about', 'About']];
const MENU_KEYS = [['recurring', 'Recurring'], ['products', 'Products'], ['purchases', 'Purchases'], ['suppliers', 'Suppliers'], ['expenses', 'Expenses'], ['cash', 'Cash & bank'], ['reports', 'Reports'], ['tax', 'Tax returns'], ['income-tax', 'Income Tax']];

export default function Settings() {
  const data = useData();
  const { settings, saveSettings, businesses, addBusiness, switchBusiness, load } = data;
  const [confirm, confirmUi] = useConfirm();
  const route = useRoute();
  const [tab, setTab] = useState(route.query.section || (canSettings(data.online?.me?.role) ? 'business' : 'users'));
  const [s, setS] = useState(settings);
  const [backups, setBackups] = useState(null);
  useEffect(() => { setS(settings); }, [settings]);
  useEffect(() => { if (tab === 'backups') api('backups').then(setBackups).catch(() => setBackups([])); }, [tab]);
  const c = countryOf(s.country);
  const set = (k) => (v) => setS((x) => ({ ...x, [k]: v }));
  const setIn = (k, sub) => (v) => setS((x) => ({ ...x, [k]: { ...(x[k] || {}), [sub]: v } }));
  const dirty = JSON.stringify(s) !== JSON.stringify(settings);
  const submit = async () => {
    const err = taxIdProblem(s.country, s.business?.taxId);
    if (err) { toast(err, 'bad'); return; }
    await saveSettings({ ...s, business: { ...(s.business || {}), taxId: s.country === 'AU' ? formatAbn(s.business?.taxId) : s.business?.taxId } });
    toast('Settings saved');
  };
  const logo = (file) => {
    if (!file) return;
    if (file.size > 600 * 1024) { toast('Pick a picture under 600 KB', 'bad'); return; }
    const r = new FileReader(); r.onload = () => setIn('look', 'logo')(r.result); r.readAsDataURL(file);
  };
  const rates = s.taxRates || c.rates;
  const hidden = hiddenScreens(s);
  const num = s.numbering || {};

  return (
    <>
      <PageBar title="Settings">
        {!['online', 'users', 'about', 'backups', 'businesses'].includes(tab) && canSettings(data.online?.me?.role) && <button type="button" className="btn pri" onClick={submit} disabled={!dirty}><Icon name="check" />{dirty ? 'Save changes' : 'Saved'}</button>}
      </PageBar>
      <div style={{ display: 'grid', gridTemplateColumns: '220px minmax(0, 1fr)', gap: 18, alignItems: 'start' }}>
        <nav className="card" style={{ padding: 8 }}>{SECTIONS.filter(([k]) => !(cloud() && ['backups', 'businesses'].includes(k)) && (canSettings(data.online?.me?.role) || ['online', 'users', 'about'].includes(k))).map(([k, l]) => <button key={k} type="button" className={`nav ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</nav>
        <section className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {tab === 'business' && <>
            <h2 style={{ fontSize: 17 }}>Business details</h2>
            <div className="grid2">
              <Field label="Country" hint="Sets the currency, tax name and address fields"><Select value={s.country} onChange={(v) => setS((x) => ({ ...x, country: v, currency: countryOf(v).currency, taxRates: undefined, invoice: { ...(x.invoice || {}), taxRate: countryOf(v).rates[0] } }))} options={COUNTRIES.map((x) => [x.code, x.name])} /></Field>
              <Field label="Kind of business"><Select value={s.businessType} onChange={(v) => setS((x) => ({ ...x, businessType: v, menuHidden: undefined }))} options={BUSINESS_TYPES.map((t) => [t.id, t.label])} /></Field>
            </div>
            <BusinessFields country={s.country} value={s.business || {}} onChange={set('business')} />
          </>}
          {tab === 'payments' && <>
            <h2 style={{ fontSize: 17 }}>How customers pay you</h2>
            <p className="muted" style={{ margin: 0 }}>Printed at the bottom of every invoice, with the invoice number as the reference.</p>
            <BankFields country={s.country} value={s.bank || {}} onChange={set('bank')} />
          </>}
          {tab === 'invoices' && <>
            <h2 style={{ fontSize: 17 }}>Invoices & tax</h2>
            <div className="grid3">
              <Field label="Invoices are due after (days)"><NumberInput value={s.invoice?.dueDays ?? 14} onChange={setIn('invoice', 'dueDays')} min="0" /></Field>
              <Field label={`${c.tax} rate on a new line`}><Select value={String(s.invoice?.taxRate ?? rates[0])} onChange={(v) => setIn('invoice', 'taxRate')(Number(v))} options={rates.map((r) => [String(r), r ? `${r}%` : 'Free (0%)'])} /></Field>
              <Field label="Tax rates offered" hint="Separate with commas"><Input value={rates.join(', ')} onChange={(v) => set('taxRates')(v.split(',').map((x) => Number(x.trim())).filter((x) => !Number.isNaN(x)))} /></Field>
            </div>
            <Check checked={s.invoice?.inclusive} onChange={setIn('invoice', 'inclusive')}>New invoices: prices already include {c.tax}</Check>
            <Field label="Invoice terms (printed)"><Text value={s.invoice?.terms} onChange={setIn('invoice', 'terms')} rows={2} /></Field>
            <Field label="Quote terms (printed)"><Text value={s.invoice?.quoteTerms} onChange={setIn('invoice', 'quoteTerms')} rows={2} /></Field>
            <h3 style={{ fontSize: 15, marginTop: 6 }}>Numbers</h3>
            {[['invoice', 'Invoices'], ['quote', 'Quotes'], ['credit', 'Credit notes'], ['receipt', 'Receipts'], ['purchase', 'Purchases'], ['order', 'Purchase orders']].map(([k, l]) => (
              <div key={k} className="grid3">
                <Field label={`${l}: starts with`}><Input value={num[k]?.prefix ?? DEFAULT_PREFIX[k]} onChange={(v) => set('numbering')({ ...num, [k]: { ...(num[k] || {}), prefix: v } })} /></Field>
                <Field label="Last number used"><NumberInput value={num[k]?.counter ?? 0} onChange={(v) => set('numbering')({ ...num, [k]: { ...(num[k] || {}), counter: v } })} min="0" /></Field>
                <Field label="Next will be"><div className="in" style={{ background: 'var(--surface-2)' }}>{(num[k]?.prefix ?? DEFAULT_PREFIX[k]) + String((Number(num[k]?.counter) || 0) + 1).padStart(num[k]?.digits || 4, '0')}</div></Field>
              </div>
            ))}
          </>}
          {tab === 'look' && <>
            <h2 style={{ fontSize: 17 }}>Look & printing</h2>
            <Field label="Logo (printed on invoices)">
              <div className="row">{s.look?.logo && <img src={s.look.logo} alt="Your logo" style={{ maxHeight: 60, maxWidth: 200 }} />}
                <input type="file" accept="image/*" onChange={(e) => logo(e.target.files?.[0])} aria-label="Choose a logo" />
                {s.look?.logo && <button type="button" className="btn sm" onClick={() => setIn('look', 'logo')('')}>Remove</button>}</div>
            </Field>
            <div className="grid2">
              <Field label="Colour on invoices"><input type="color" value={s.look?.accent || '#0b5cff'} onChange={(e) => setIn('look', 'accent')(e.target.value)} style={{ width: 80, height: 40, border: 0, background: 'none' }} /></Field>
              <Field label="Line at the very bottom (optional)"><Input value={s.look?.footer} onChange={setIn('look', 'footer')} placeholder="Thank you for your business" /></Field>
            </div>
            <Check checked={s.look?.amountWords} onChange={setIn('look', 'amountWords')}>Print the total in words</Check>
          </>}
          {tab === 'menu' && <>
            <h2 style={{ fontSize: 17 }}>Menu</h2>
            <p className="muted" style={{ margin: 0 }}>Tick the screens to show. Hiding one never deletes anything.</p>
            {MENU_KEYS.map(([k, l]) => <Check key={k} checked={!hidden.includes(k)} onChange={(on) => set('menuHidden')(on ? hidden.filter((x) => x !== k) : [...hidden, k])}>{l}</Check>)}
          </>}
          {tab === 'books' && <>
            <h2 style={{ fontSize: 17 }}>Close the books</h2>
            <p className="muted" style={{ margin: 0 }}>After a {c.taxReturn} is lodged, close the books up to its last day so nothing in it changes by mistake.</p>
            <div className="grid2"><Field label="Closed up to and including"><Input type="date" value={s.lockDate || ''} onChange={(v) => set('lockDate')(v || null)} /></Field></div>
            {s.lockDate && <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => set('lockDate')(null)}>Open the books again</button>}
          </>}
          {tab === 'backups' && <>
            <h2 style={{ fontSize: 17 }}>Backups</h2>
            <p className="muted" style={{ margin: 0 }}>A copy of each business is made every day the program opens; the newest 30 are kept on this PC. Copy the backups folder to a USB drive or cloud folder now and then.</p>
            <div className="row"><button type="button" className="btn" onClick={async () => { setBackups(await api('backups', { method: 'POST' })); toast('Backed up'); }}><Icon name="download" />Back up now</button></div>
            {backups && (backups.length ? <table className="list"><tbody>{backups.map((b) => <tr key={b}><td>{shortDate(b.match(/\d{4}-\d{2}-\d{2}/)?.[0])}</td><td className="muted small">{b}</td><td className="num"><button type="button" className="btn sm" onClick={async () => {
              if (!await confirm('Restore this backup?', 'This business goes back to how it was that day. A copy of today\'s file is kept first.', 'Restore', true)) return;
              await api('backups/restore', { method: 'POST', body: { name: b } }); await load(); toast('Restored');
            }}>Restore</button></td></tr>)}</tbody></table> : <p className="muted">No backups yet.</p>)}
          </>}
          {tab === 'businesses' && <>
            <h2 style={{ fontSize: 17 }}>Your businesses</h2>
            <p className="muted" style={{ margin: 0 }}>Each business has its own invoices, clients, numbers and books.</p>
            <table className="list"><tbody>{businesses.list.map((b) => <tr key={b.id}><td><b>{b.name}</b>{b.id === businesses.current && <span className="pill active" style={{ marginLeft: 8 }}>Open now</span>}</td><td className="num">{b.id !== businesses.current && <button type="button" className="btn sm" onClick={() => switchBusiness(b.id)}>Open</button>}</td></tr>)}</tbody></table>
            <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => { const n = window.prompt('Name of the new business'); if (n) addBusiness(n); }}><Icon name="plus" />Add another business</button>
          </>}
          {tab === 'about' && <AboutBody />}
          {tab === 'online' && <OnlineSettings />}
          {tab === 'users' && <UsersSettings />}
        </section>
      </div>
      {confirmUi}
    </>
  );
}
