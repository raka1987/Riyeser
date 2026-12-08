// Riyeser Invoices - talking to the local server, and the records every screen shares.
import { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import { countryOf, DEFAULT_COUNTRY } from '../shared/countries.mjs';
import { withBalances } from '../shared/ledger.mjs';
import { today } from '../shared/dates.mjs';

// On the web and phone (riyeser.com/invoices) the same requests are answered in the browser (web/cloud/backend.mjs).
export const cloud = () => globalThis.riyeserBackend || null;
export async function api(path, { method = 'GET', body } = {}) {
  if (cloud()) return cloud().request(path, { method, body });
  const r = await fetch(`/api/${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(json.error || `Request failed (${r.status})`);
  return json;
}

const KINDS = ['customers', 'items', 'documents', 'payments', 'recurring', 'suppliers', 'purchases', 'expenses', 'accounts', 'moves', 'adjustments'];
const Data = createContext(null);
export const useData = () => useContext(Data);

// ---- Toasts -------------------------------------------------------------------------
let pushToast = () => {};
export const toast = (text, tone = '') => pushToast({ text, tone, id: Math.random() });
export function Toasts() {
  const [list, setList] = useState([]);
  useEffect(() => { pushToast = (t) => { setList((l) => [...l, t]); setTimeout(() => setList((l) => l.filter((x) => x.id !== t.id)), 4200); }; }, []);
  return <div className="toasts" role="status">{list.map((t) => <div key={t.id} className={`toast ${t.tone}`}>{t.text}</div>)}</div>;
}

export function DataProvider({ children }) {
  const [state, setState] = useState({ ready: false, settings: {}, businesses: { list: [] }, trash: {} });
  const load = useCallback(async () => {
    const [settings, businesses, ...lists] = await Promise.all([api('settings'), api('businesses'), ...KINDS.map((k) => api(k))]);
    setState((s) => ({ ...s, ready: true, settings, businesses, ...Object.fromEntries(KINDS.map((k, i) => [k, lists[i]])) }));
  }, []);
  useEffect(() => { load().catch((e) => setState((s) => ({ ...s, ready: true, error: e.message }))); }, [load]);
  // Synced with Riyeser online: when changes come down from the phone or another PC, show them.
  useEffect(() => {
    let last = null;
    const check = () => {
      api('online').then((o) => { if (last !== null && o.changeCount !== last) load().catch(() => {}); last = o.changeCount; setState((s) => (JSON.stringify(s.online) === JSON.stringify(o) ? s : { ...s, online: o })); }).catch(() => {});
    };
    check();
    const t = setInterval(check, cloud() ? 5000 : 15000);
    return () => clearInterval(t);
  }, [load]);

  const reload = useCallback(async (kind) => {
    const list = await api(kind);
    setState((s) => ({ ...s, [kind]: list }));
  }, []);
  const save = useCallback(async (kind, rec) => {
    const out = rec.id ? await api(`${kind}/${rec.id}`, { method: 'PUT', body: rec }) : await api(kind, { method: 'POST', body: rec });
    setState((s) => {
      const list = s[kind] || [];
      return { ...s, [kind]: list.some((x) => x.id === out.id) ? list.map((x) => (x.id === out.id ? out : x)) : [...list, out] };
    });
    return out;
  }, []);
  const remove = useCallback(async (kind, id) => {
    await api(`${kind}/${id}`, { method: 'DELETE' });
    setState((s) => ({ ...s, [kind]: (s[kind] || []).filter((x) => x.id !== id) }));
  }, []);
  const restore = useCallback(async (kind, id) => { await api(`${kind}/${id}/restore`, { method: 'POST' }); await reload(kind); }, [reload]);
  const purge = useCallback(async (kind, id) => { await api(`${kind}/${id}?forever=1`, { method: 'DELETE' }); }, []);
  const saveSettings = useCallback(async (patch) => {
    const settings = await api('settings', { method: 'PUT', body: patch });
    const businesses = await api('businesses');
    setState((s) => ({ ...s, settings, businesses }));
    return settings;
  }, []);
  const switchBusiness = useCallback(async (id) => { await api(`businesses/${id}`, { method: 'PUT' }); await load(); }, [load]);
  const addBusiness = useCallback(async (name) => { await api('businesses', { method: 'POST', body: { name } }); await load(); }, [load]);

  // Use a fresh online status at once (after signing in, picking who's using the PC, changing users).
  const setOnline = useCallback((o) => setState((s) => ({ ...s, online: o })), []);

  const value = useMemo(() => {
    const country = countryOf(state.settings.country || DEFAULT_COUNTRY);
    const currency = state.settings.currency || country.currency;
    const day = today();
    const docs = withBalances(state.documents || [], state.payments || [], day);
    return { ...state, country, currency, taxName: state.settings.taxName || country.tax, today: day, docs, load, reload, save, remove, restore, purge, saveSettings, switchBusiness, addBusiness, setOnline };
  }, [state, setOnline, load, reload, save, remove, restore, purge, saveSettings, switchBusiness, addBusiness]);

  return <Data.Provider value={value}>{children}</Data.Provider>;
}
