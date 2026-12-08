// Riyeser Invoices - building blocks shared by the screens.
import { useEffect, useRef, useState } from 'react';
import Icon from './icons.jsx';
import { money } from '../../shared/money.mjs';
import { useData } from '../data.jsx';

export function Field({ label, hint, error, children, className = '' }) {
  return (
    <label className={`field ${className}`}>
      {label && <span>{label}</span>}
      {children}
      {error ? <small className="err">{error}</small> : hint ? <small>{hint}</small> : null}
    </label>
  );
}

export function Input({ value, onChange, ...rest }) {
  return <input className="in" value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} />;
}
export function NumberInput({ value, onChange, ...rest }) {
  return <input className="in" type="number" step="any" inputMode="decimal" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} {...rest} />;
}
export function Select({ value, onChange, options, ...rest }) {
  return (
    <select className="in" value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest}>
      {options.map((o) => (Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o}</option>))}
    </select>
  );
}
export function Text({ value, onChange, rows = 3, ...rest }) {
  return <textarea className="in" rows={rows} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} />;
}
export function Check({ checked, onChange, children }) {
  return <label className="check"><input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} /><span>{children}</span></label>;
}

export function Money({ value, currency }) {
  const { currency: home } = useData();
  return <>{money(value, currency || home, home)}</>;
}

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><h2>{title}</h2><span className="spacer" />
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><Icon name="x" /></button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

// Ask before doing something that can't easily be undone.
export function useConfirm() {
  const [ask, setAsk] = useState(null);
  const confirm = (title, text, yes = 'OK', danger = false) => new Promise((res) => setAsk({ title, text, yes, danger, res }));
  const ui = ask && (
    <Modal title={ask.title} onClose={() => { ask.res(false); setAsk(null); }}
      footer={<><button type="button" className="btn" onClick={() => { ask.res(false); setAsk(null); }}>Cancel</button>
        <button type="button" className={`btn ${ask.danger ? 'danger' : 'pri'}`} onClick={() => { ask.res(true); setAsk(null); }}>{ask.yes}</button></>}>
      <p style={{ margin: 0 }}>{ask.text}</p>
    </Modal>
  );
  return [confirm, ui];
}

export function Pill({ status, children }) {
  return <span className={`pill ${status}`}>{children || LABEL[status] || status}</span>;
}
const LABEL = { paid: 'Paid', unpaid: 'Unpaid', overdue: 'Overdue', 'part-paid': 'Part paid', cancelled: 'Cancelled', draft: 'Draft', sent: 'Waiting', accepted: 'Accepted', declined: 'Declined', expired: 'Expired', invoiced: 'Invoiced', issued: 'Issued', refunded: 'Refunded', active: 'Active', paused: 'Paused' };

// A button that opens a small menu of actions.
export function MenuButton({ label, icon, items, className = 'btn' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', off); return () => document.removeEventListener('mousedown', off);
  }, [open]);
  return (
    <div className="rel" ref={ref}>
      <button type="button" className={className} onClick={() => setOpen((o) => !o)} aria-expanded={open}>{icon && <Icon name={icon} />}{label}{label && <Icon name="chevron" size={14} />}</button>
      {open && <div className="menu-pop">{items.filter(Boolean).map((it) => (
        <button key={it.label} type="button" onClick={() => { setOpen(false); it.onClick(); }}>{it.icon && <Icon name={it.icon} />}{it.label}</button>
      ))}</div>}
    </div>
  );
}

// Type to find a record; Enter picks the first match.
export function Picker({ value, onText, options, onPick, placeholder, render, onNew, newLabel }) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const q = String(value || '').toLowerCase().trim();
  const found = options.filter((o) => !q || o.label.toLowerCase().includes(q) || (o.extra || '').toLowerCase().includes(q)).slice(0, 30);
  return (
    <div className="rel">
      <input className="in" value={value || ''} placeholder={placeholder} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { onText(e.target.value); setOpen(true); setHi(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, found.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
          if (e.key === 'Enter' && open && found[hi]) { e.preventDefault(); onPick(found[hi].value); setOpen(false); }
        }} />
      {open && (found.length > 0 || onNew) && (
        <div className="picker">
          {found.map((o, i) => (
            <button key={o.key || o.label} type="button" className={i === hi ? 'hi' : ''} onMouseDown={(e) => { e.preventDefault(); onPick(o.value); setOpen(false); }}>
              {render ? render(o) : <><span>{o.label}</span><span className="muted small">{o.extra}</span></>}
            </button>
          ))}
          {onNew && q && !found.some((o) => o.label.toLowerCase() === q) && (
            <button type="button" onMouseDown={(e) => { e.preventDefault(); onNew(value); setOpen(false); }}><span>+ {newLabel || 'Add'} “{value}”</span></button>
          )}
        </div>
      )}
    </div>
  );
}

export function Empty({ title, children, action }) {
  return <div className="empty"><b>{title}</b>{children}{action && <div style={{ marginTop: 14 }}>{action}</div>}</div>;
}
