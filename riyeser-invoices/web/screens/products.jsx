// Riyeser Invoices - Products: goods and services you sell, prices, tax and stock.
import { useMemo, useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar } from '../app.jsx';
import { useData, toast } from '../data.jsx';
import { Money, Empty, Modal, Field, Input, NumberInput, Select, Check, Text, useConfirm } from '../parts/ui.jsx';
import { stockLevels, lowStock, makeBarcode } from '../../shared/stock.mjs';

const UNITS = ['', 'each', 'hr', 'day', 'm', 'm²', 'm³', 'kg', 'L', 'box', 'pack', 'set', 'job'];

function ProductForm({ start, onClose }) {
  const { save, settings, country, items = [] } = useData();
  const rates = settings.taxRates || country.rates;
  const [p, setP] = useState({ kind: 'goods', taxRate: rates[0], unit: '', ...start });
  const set = (k) => (v) => setP((x) => ({ ...x, [k]: v }));
  const submit = async () => {
    if (!p.name?.trim()) { toast('Name the product or service', 'bad'); return; }
    if (p.barcode && items.some((i) => i.id !== p.id && i.barcode === p.barcode)) { toast('Another product already has that barcode', 'bad'); return; }
    await save('items', { ...p, name: p.name.trim(), price: p.price === '' ? 0 : Number(p.price) || 0, cost: p.cost === '' ? '' : Number(p.cost) || 0, taxRate: Number(p.taxRate) || 0, trackStock: p.kind === 'goods' && !!p.trackStock });
    toast(`${p.name} saved`); onClose();
  };
  const margin = Number(p.price) > 0 && Number(p.cost) > 0 ? Math.round(((p.price - p.cost) / p.price) * 100) : null;
  return (
    <Modal title={p.id ? p.name : 'New product or service'} onClose={onClose} wide
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn pri" onClick={submit}>Save</button></>}>
      <div className="tabs">{[['goods', 'Goods'], ['service', 'Service']].map(([k, l]) => <button key={k} type="button" className={`tab soft ${p.kind === k ? 'on' : ''}`} onClick={() => set('kind')(k)}>{l}</button>)}</div>
      <div className="grid2">
        <Field label="Name"><Input value={p.name} onChange={set('name')} autoFocus /></Field>
        <Field label="Category (optional)"><Input value={p.category} onChange={set('category')} list="cats" /><datalist id="cats">{[...new Set(items.map((i) => i.category).filter(Boolean))].map((c) => <option key={c} value={c} />)}</datalist></Field>
      </div>
      <Field label="Description (printed on the invoice)"><Text value={p.description} onChange={set('description')} rows={2} /></Field>
      <div className="grid4">
        <Field label={`Selling price${p.inclusive ? ` (incl. ${settings.taxName || country.tax})` : ''}`}><NumberInput value={p.price} onChange={set('price')} min="0" /></Field>
        <Field label="Cost price (private)" hint={margin !== null ? `Margin ${margin}%` : ''}><NumberInput value={p.cost} onChange={set('cost')} min="0" /></Field>
        <Field label={settings.taxName || country.tax}><Select value={String(p.taxRate)} onChange={(v) => set('taxRate')(Number(v))} options={rates.map((r) => [String(r), r ? `${r}%` : 'Free (0%)'])} /></Field>
        <Field label="Unit"><Select value={p.unit} onChange={set('unit')} options={UNITS.map((u) => [u, u || 'None'])} /></Field>
      </div>
      {p.kind === 'goods' && <>
        <div className="grid2">
          <Field label="SKU / code (optional)"><Input value={p.sku} onChange={set('sku')} /></Field>
          <Field label="Barcode (optional)"><div className="row" style={{ flexWrap: 'nowrap' }}><Input value={p.barcode} onChange={set('barcode')} placeholder="Scan or type" /><button type="button" className="btn" onClick={() => set('barcode')(makeBarcode(Date.now()))} title="Make a barcode for this item">Generate</button></div></Field>
        </div>
        <Check checked={p.trackStock} onChange={set('trackStock')}>Keep count of stock</Check>
        {p.trackStock && <div className="grid2">
          <Field label="Stock on hand when you started"><NumberInput value={p.opening} onChange={set('opening')} /></Field>
          <Field label="Warn me when stock gets down to (optional)"><NumberInput value={p.reorderAt} onChange={set('reorderAt')} min="0" /></Field>
        </div>}
      </>}
    </Modal>
  );
}

function Adjust({ item, level, onClose }) {
  const { save, today } = useData();
  const [count, setCount] = useState(level);
  const [reason, setReason] = useState('Stocktake');
  const submit = async () => {
    const diff = Number(count) - level;
    if (!diff) { onClose(); return; }
    await save('adjustments', { itemId: item.id, itemName: item.name, date: today, qty: diff, reason });
    toast(`${item.name}: stock now ${count}`); onClose();
  };
  return (
    <Modal title={`Adjust stock: ${item.name}`} onClose={onClose} footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn pri" onClick={submit}>Save</button></>}>
      <p className="muted" style={{ margin: 0 }}>The app counts {level} on hand. Type what you actually have.</p>
      <div className="grid2">
        <Field label="Counted on hand"><NumberInput value={count} onChange={setCount} /></Field>
        <Field label="Why"><Select value={reason} onChange={setReason} options={['Stocktake', 'Damaged', 'Lost or stolen', 'Used on a job', 'Found', 'Other']} /></Field>
      </div>
    </Modal>
  );
}

export default function Products() {
  const data = useData();
  const { items = [], remove, save } = data;
  const [confirm, confirmUi] = useConfirm();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [editing, setEditing] = useState(null);
  const [adjusting, setAdjusting] = useState(null);
  const levels = useMemo(() => stockLevels(items, data), [items, data]);
  const low = lowStock(items, levels);
  const cats = [...new Set(items.map((i) => i.category).filter(Boolean))].sort();
  const rows = items.filter((i) => !i.archived && (!cat || i.category === cat) && (!q || `${i.name} ${i.sku || ''} ${i.barcode || ''} ${i.category || ''}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <>
      <PageBar title="Products" meta={`${items.filter((i) => !i.archived).length} items`}>
        <button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New product</button>
      </PageBar>
      {low.length > 0 && <div className="notice warn"><Icon name="box" /><span><b>Low stock:</b> {low.map((i) => `${i.name} (${levels[i.id]})`).join(', ')}</span></div>}
      <section className="card">
        <div className="card-head">
          <label className="search" style={{ flex: '1 1 260px', width: 'auto' }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, code or barcode…" aria-label="Search products" /></label>
          {cats.length > 0 && <div style={{ width: 180 }}><Select value={cat} onChange={setCat} aria-label="Category" options={[['', 'All categories'], ...cats]} /></div>}
        </div>
        {rows.length === 0 ? <Empty title={items.length ? 'No match' : 'No products yet'} action={!items.length && <button type="button" className="btn pri" onClick={() => setEditing({})}><Icon name="plus" />New product</button>}>Save what you sell once, then pick it on every invoice.</Empty> : (
          <div className="table-wrap"><table className="list">
            <thead><tr><th>Name</th><th>Code</th><th className="num">Price</th><th className="num">{data.taxName}</th><th className="num">Stock</th><th /></tr></thead>
            <tbody>{rows.map((i) => (
              <tr key={i.id} className="click" onClick={() => setEditing(i)}>
                <td><b style={{ color: 'var(--ink)' }}>{i.name}</b><div className="muted small">{i.kind === 'service' ? 'Service' : 'Goods'}{i.category ? ` · ${i.category}` : ''}</div></td>
                <td className="small">{i.sku}{i.barcode && <div className="muted">{i.barcode}</div>}</td>
                <td className="num"><Money value={i.price} />{i.unit && <span className="muted small"> /{i.unit}</span>}</td>
                <td className="num">{i.taxRate ? `${i.taxRate}%` : 'Free'}</td>
                <td className="num">{i.trackStock ? <b style={{ color: low.includes(i) ? 'var(--warn)' : undefined }}>{levels[i.id]}</b> : <span className="muted">—</span>}</td>
                <td onClick={(e) => e.stopPropagation()}><div className="actions">
                  {i.trackStock && <button type="button" className="btn sm" onClick={() => setAdjusting(i)}>Adjust</button>}
                  <button type="button" className="iconbtn" aria-label={`Delete ${i.name}`} title="Delete" onClick={async () => {
                    const used = data.documents?.some((d) => (d.lines || []).some((l) => l.itemId === i.id));
                    if (used) { if (await confirm(`Hide ${i.name}?`, "It's on invoices, so it's hidden from lists instead of deleted.", 'Hide')) save('items', { ...i, archived: true }); }
                    else if (await confirm(`Delete ${i.name}?`, 'It moves to Trash.', 'Delete', true)) remove('items', i.id);
                  }}><Icon name="trash" /></button>
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </section>
      {editing && <ProductForm start={editing} onClose={() => setEditing(null)} />}
      {adjusting && <Adjust item={adjusting} level={levels[adjusting.id] || 0} onClose={() => setAdjusting(null)} />}
      {confirmUi}
    </>
  );
}
