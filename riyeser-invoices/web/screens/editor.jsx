// Riyeser Invoices - New Invoice / an invoice, quote or credit note, with its live preview.
//   #/invoice/new[?type=quote|credit][&copy=<id>][&from=<quote id>][&for=<invoice id>][&customer=<id>]
//   #/invoice/<id>[?print=1]
import { useEffect, useMemo, useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar, go, useRoute } from '../app.jsx';
import { useData, toast } from '../data.jsx';
import { Field, Input, NumberInput, Select, Text, Check, Money, Picker, MenuButton, Pill, useConfirm } from '../parts/ui.jsx';
import Paper from '../parts/paper.jsx';
import ReceivePayment from '../parts/receive-payment.jsx';
import ClientForm from '../parts/client-form.jsx';
import { documentTotals, lineAmount, r2 } from '../../shared/money.mjs';
import { addDays, shortDate } from '../../shared/dates.mjs';
import { CURRENCIES } from '../../shared/countries.mjs';

const TYPE_NAME = { invoice: 'Invoice', quote: 'Quote', credit: 'Credit note' };
const newKey = () => Math.random().toString(36).slice(2, 9);
const blankLine = (rate) => ({ key: newKey(), itemId: '', name: '', description: '', qty: 1, unit: '', price: '', discount: '', discountType: 'percent', taxRate: rate });
const snapshot = (c) => (c ? { id: c.id, name: c.name, contact: c.contact, email: c.email, phone: c.phone, street: c.street, town: c.town, region: c.region, postcode: c.postcode, country: c.country, taxId: c.taxId } : {});

export default function Editor() {
  const { id, query } = useRoute();
  const data = useData();
  const { settings, country, currency, customers = [], items = [], docs, today, save } = data;
  const [confirm, confirmUi] = useConfirm();
  const inv = settings.invoice || {};
  const rates = settings.taxRates || country.rates;
  const existing = id !== 'new' ? docs.find((d) => d.id === id) : null;

  const [doc, setDoc] = useState(() => {
    if (existing) return { ...existing, lines: (existing.lines || []).map((l) => ({ key: newKey(), ...l })) };
    const type = query.type || 'invoice';
    const base = { type, date: today, dueDate: addDays(today, inv.dueDays ?? 14), validUntil: addDays(today, 30), currency, inclusive: !!inv.inclusive,
      notes: '', terms: type === 'quote' ? (inv.quoteTerms || 'This quote is valid for 30 days.') : type === 'invoice' ? (inv.terms || '') : '', lines: [blankLine(inv.taxRate ?? rates[0])], customer: {} };
    const src = docs.find((d) => d.id === (query.copy || query.from || query.for));
    if (src) {
      const lines = src.lines.map((l) => ({ ...l, key: newKey() }));
      if (query.copy) return { ...base, type: src.type, customerId: src.customerId, customer: src.customer, lines, notes: src.notes, terms: src.terms, inclusive: src.inclusive, currency: src.currency, docDiscount: src.docDiscount, docDiscountType: src.docDiscountType, shipping: src.shipping };
      if (query.from) return { ...base, type: 'invoice', fromQuote: src.id, fromQuoteNumber: src.number, customerId: src.customerId, customer: src.customer, lines, notes: src.notes, terms: inv.terms || '', inclusive: src.inclusive, currency: src.currency, docDiscount: src.docDiscount, docDiscountType: src.docDiscountType, shipping: src.shipping, reference: src.reference };
      if (query.for) return { ...base, type: 'credit', creditFor: src.id, creditForNumber: src.number, customerId: src.customerId, customer: src.customer, lines, inclusive: src.inclusive, currency: src.currency, notes: `Credit for invoice ${src.number}` };
    }
    if (query.customer) { const c = customers.find((x) => x.id === query.customer); if (c) return { ...base, customerId: c.id, customer: snapshot(c) }; }
    return base;
  });
  const [clientText, setClientText] = useState(doc.customer?.name || '');
  const [showMore, setShowMore] = useState(!!(doc.docDiscount || doc.shipping || doc.reference));
  const [paying, setPaying] = useState(query.pay === '1');
  const [newClient, setNewClient] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const set = (patch) => { setDoc((d) => ({ ...d, ...patch })); setDirty(true); };
  const setLine = (key, patch) => set({ lines: doc.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) });

  const totals = useMemo(() => documentTotals(doc.lines, { inclusive: doc.inclusive, docDiscount: doc.docDiscount, docDiscountType: doc.docDiscountType, shipping: doc.shipping, rounding: doc.rounding }), [doc]);
  const live = existing ? docs.find((d) => d.id === existing.id) : null;
  const locked = !!(existing && (existing.cancelled));

  useEffect(() => { if (query.print === '1' && existing) setTimeout(() => window.print(), 300); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const warn = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const pickClient = (cid) => {
    const c = customers.find((x) => x.id === cid);
    setClientText(c?.name || '');
    const patch = { customerId: cid, customer: snapshot(c) };
    if (doc.type === 'invoice' && c?.dueDays !== undefined && c?.dueDays !== '') patch.dueDate = addDays(doc.date, Number(c.dueDays));
    set(patch);
  };
  const pickItem = (key, itemId) => {
    const it = items.find((x) => x.id === itemId);
    if (!it) return;
    setLine(key, { itemId, name: it.name, description: it.description || '', unit: it.unit || '', price: it.price ?? '', taxRate: it.taxRate ?? (inv.taxRate ?? rates[0]) });
  };
  const moveLine = (i, by) => { const l = [...doc.lines]; const [x] = l.splice(i, 1); l.splice(i + by, 0, x); set({ lines: l }); };

  const problems = () => {
    if (!doc.customer?.name?.trim()) return 'Add the client this is for';
    if (!doc.lines.some((l) => (l.name || l.description) && Number(l.qty))) return 'Add at least one line';
    if (doc.lines.some((l) => (l.name || l.description) && (l.price === '' || l.price === null))) return 'Every line needs a price (0 is fine)';
    if (doc.type === 'invoice' && doc.dueDate && doc.dueDate < doc.date) return 'The due date is before the invoice date';
    return '';
  };

  const submit = async (after = '') => {
    const p = problems(); if (p) { toast(p, 'bad'); return; }
    setBusy(true);
    try {
      let customerId = doc.customerId;
      // A client typed by name is saved to Clients, so it can be picked next time.
      if (!customerId) {
        const same = customers.find((c) => c.name.trim().toLowerCase() === doc.customer.name.trim().toLowerCase());
        customerId = same?.id || (await save('customers', { name: doc.customer.name.trim(), country: settings.country })).id;
      }
      const clean = { ...doc, draft: doc.type === 'quote' ? after === 'draft' || (!!existing && !!doc.draft && after !== 'send') : doc.draft, customerId, lines: doc.lines.filter((l) => l.name || l.description || Number(l.price)).map(({ key, ...l }) => ({ ...l, qty: Number(l.qty) || 0, price: Number(l.price) || 0, taxRate: Number(l.taxRate) || 0, discount: Number(l.discount) || 0 })), total: totals.total };
      delete clean.totals; delete clean.paid; delete clean.credited; delete clean.balance; delete clean.status;
      const out = await save('documents', clean);
      if (doc.fromQuote && !existing) {
        const q = docs.find((d) => d.id === doc.fromQuote);
        if (q) { const { totals: _t, paid: _p, credited: _c, balance: _b, status: _s, ...rest } = q; await save('documents', { ...rest, convertedTo: out.id, convertedNumber: out.number, quoteStatus: 'accepted' }); }
      }
      setDirty(false);
      toast(`${TYPE_NAME[out.type]} ${out.number} saved`);
      if (after === 'draft' || (doc.type === 'quote' && !existing && !after)) { go('quotes'); return; }
      if (after === 'new') { go(`invoice/new${doc.type !== 'invoice' ? `?type=${doc.type}` : ''}`); return; }
      if (after === 'print') { go(`invoice/${out.id}?print=1`); return; }
      if (after === 'pay') { go(`invoice/${out.id}?pay=1`); return; }
      if (!existing) go(`invoice/${out.id}`); else setBusy(false);
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };

  const setQuoteStatus = async (s) => { await save('documents', { ...strip(existing), quoteStatus: s }); toast(`Marked ${s}`); };
  const cancel = async () => {
    if (!await confirm(`Cancel ${existing.number}?`, 'It keeps its number but stops counting in totals, reports and tax returns. You can undo it.', 'Cancel it', true)) return;
    await save('documents', { ...strip(existing), cancelled: true }); toast(`${existing.number} cancelled`);
  };

  const title = existing ? `${TYPE_NAME[doc.type]} ${existing.number}` : `New ${TYPE_NAME[doc.type].toLowerCase()}`;
  return (
    <>
      <PageBar title={title} meta={live ? <Pill status={live.status} /> : null}>
        {existing && <button type="button" className="btn" onClick={() => window.print()}><Icon name="print" />Print / PDF</button>}
        {existing && doc.type === 'invoice' && !doc.cancelled && live?.balance > 0.004 && <button type="button" className="btn" onClick={() => setPaying(true)}><Icon name="money" />Record payment</button>}
        {existing && doc.type === 'quote' && !doc.convertedTo && <button type="button" className="btn" onClick={() => go(`invoice/new?from=${existing.id}`)}><Icon name="arrow" />Turn into invoice</button>}
        {!locked && <MenuButton className="btn pri" label={busy ? 'Saving…' : 'Save'} icon="check" items={[
          { label: existing ? 'Save changes' : 'Save', icon: 'check', onClick: () => submit() },
          { label: 'Save and print', icon: 'print', onClick: () => submit('print') },
          { label: 'Save and start another', icon: 'plus', onClick: () => submit('new') },
          doc.type === 'quote' && !existing && { label: 'Save as draft (not sent yet)', icon: 'file', onClick: () => submit('draft') },
          doc.type === 'quote' && existing && doc.draft && { label: 'Finish: mark as sent', icon: 'send', onClick: () => submit('send') },
          doc.type === 'invoice' && { label: 'Save and record payment', icon: 'money', onClick: () => submit('pay') },
        ]} />}
      </PageBar>

      {doc.cancelled && <div className="notice bad no-print"><Icon name="ban" />This {TYPE_NAME[doc.type].toLowerCase()} is cancelled. <button type="button" className="linkbtn" onClick={async () => { await save('documents', { ...strip(existing), cancelled: false }); setDoc((d) => ({ ...d, cancelled: false })); toast('Back again'); }}>Undo cancel</button></div>}
      {doc.convertedTo && <div className="notice ok no-print"><Icon name="check" />Turned into invoice {doc.convertedNumber}. <a href={`#/invoice/${doc.convertedTo}`}>Open it</a></div>}
      {doc.fromQuote && <div className="notice no-print"><Icon name="file" />From quote {doc.fromQuoteNumber}: saving this invoice marks the quote accepted.</div>}

      <div className="editor">
        <div className="no-print" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <section className="card pad" aria-label="Details">
            <div className="grid3">
              <Field label="Type">
                <Select value={doc.type} onChange={(t) => set({ type: t })} disabled={!!existing} options={[['invoice', 'Invoice'], ['quote', 'Quote'], ['credit', 'Credit note']]} />
              </Field>
              <Field label="Date"><Input type="date" value={doc.date} onChange={(v) => set({ date: v, ...(doc.type === 'invoice' && !existing ? { dueDate: addDays(v, inv.dueDays ?? 14) } : {}) })} /></Field>
              {doc.type === 'invoice' && <Field label="Due date" hint={doc.dueDate ? `${Math.round((Date.parse(doc.dueDate) - Date.parse(doc.date)) / 86400000)} days` : ''}><Input type="date" value={doc.dueDate} onChange={(v) => set({ dueDate: v })} /></Field>}
              {doc.type === 'quote' && <Field label="Valid until"><Input type="date" value={doc.validUntil} onChange={(v) => set({ validUntil: v })} /></Field>}
              {doc.type === 'credit' && <Field label="Credit for invoice">
                <Select value={doc.creditFor || ''} onChange={(v) => set({ creditFor: v, creditForNumber: docs.find((d) => d.id === v)?.number || '' })}
                  options={[['', 'Not against one invoice'], ...docs.filter((d) => d.type === 'invoice' && !d.cancelled && (!doc.customerId || d.customerId === doc.customerId)).map((d) => [d.id, `${d.number} · ${d.customer?.name || ''}`])]} />
              </Field>}
            </div>
            <div className="grid2" style={{ marginTop: 12 }}>
              <Field label="Client">
                <Picker value={clientText} placeholder="Type a client's name"
                  onText={(v) => { setClientText(v); set({ customerId: '', customer: { name: v } }); }}
                  options={customers.map((c) => ({ key: c.id, label: c.name, extra: [c.town, c.email].filter(Boolean).join(' · '), value: c.id }))}
                  onPick={pickClient} onNew={(name) => setNewClient({ name })} newLabel="Add client" />
              </Field>
              <Field label="Reference / order no. (optional)"><Input value={doc.reference} onChange={(v) => set({ reference: v })} placeholder="Customer's PO, job number…" /></Field>
            </div>
            {doc.customerId && (() => { const owed = docs.filter((d) => d.customerId === doc.customerId && d.id !== doc.id && d.type === 'invoice' && !d.cancelled).reduce((s, d) => s + d.balance, 0); return owed > 0.004 ? <p className="muted small" style={{ margin: '8px 0 0' }}>{doc.customer.name} already owes <Money value={owed} /> on other invoices.</p> : null; })()}
          </section>

          <section className="card" aria-label="Lines">
            <div className="card-head"><h2>What you&apos;re charging for</h2><span className="spacer" />
              <Check checked={doc.inclusive} onChange={(v) => set({ inclusive: v })}>Prices include {data.taxName}</Check></div>
            <div style={{ padding: '4px 18px 8px' }}>
              {doc.lines.map((l, i) => (
                <div key={l.key} className="line">
                  <div className="line-item">
                    <Picker value={l.name} placeholder="Product, service or description" onText={(v) => setLine(l.key, { name: v, itemId: '' })}
                      options={items.filter((it) => !it.archived).map((it) => ({ key: it.id, label: it.name, extra: [it.sku, it.price !== undefined ? String(it.price) : ''].filter(Boolean).join(' · '), value: it.id }))}
                      onPick={(itemId) => pickItem(l.key, itemId)} />
                    <textarea className="in" rows={1} value={l.description} placeholder="Details (optional)" onChange={(e) => setLine(l.key, { description: e.target.value })} aria-label="Details" />
                  </div>
                  <div className="line-nums">
                    <Field label={`Qty${l.unit ? ` (${l.unit})` : ''}`}><NumberInput value={l.qty} onChange={(v) => setLine(l.key, { qty: v })} /></Field>
                    <Field label="Price"><NumberInput value={l.price} onChange={(v) => setLine(l.key, { price: v })} /></Field>
                    <Field label="Discount"><div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}><NumberInput value={l.discount} onChange={(v) => setLine(l.key, { discount: v })} aria-label="Discount" />
                      <select className="in" style={{ width: 52, padding: '6px 4px', flex: 'none' }} value={l.discountType} onChange={(e) => setLine(l.key, { discountType: e.target.value })} aria-label="Discount type"><option value="percent">%</option><option value="amount">$</option></select></div></Field>
                    <Field label={data.taxName}><Select value={String(l.taxRate)} onChange={(v) => setLine(l.key, { taxRate: Number(v) })} options={[...new Set([...rates, Number(l.taxRate) || 0])].map((r) => [String(r), r ? `${r}%` : 'Free (0%)'])} /></Field>
                    <div className="line-amt"><span className="muted small">Amount</span><b><Money value={lineAmount(l)} currency={doc.currency} /></b></div>
                    <div className="line-act">
                      <button type="button" className="iconbtn" disabled={i === 0} onClick={() => moveLine(i, -1)} aria-label="Move up" title="Move up">↑</button>
                      <button type="button" className="iconbtn" onClick={() => set({ lines: doc.lines.length > 1 ? doc.lines.filter((x) => x.key !== l.key) : [blankLine(inv.taxRate ?? rates[0])] })} aria-label="Remove line" title="Remove line"><Icon name="x" size={14} /></button>
                    </div>
                  </div>
                </div>
              ))}
              <div className="row" style={{ padding: '8px 6px' }}>
                <button type="button" className="btn sm" onClick={() => set({ lines: [...doc.lines, blankLine(inv.taxRate ?? rates[0])] })}><Icon name="plus" size={14} />Add line</button>
                <button type="button" className="linkbtn small" onClick={() => setShowMore(!showMore)}>{showMore ? 'Fewer options' : 'Discount, delivery, currency…'}</button>
              </div>
              {showMore && <div className="grid4" style={{ padding: '4px 6px 10px' }}>
                <Field label="Discount on the whole invoice"><div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}><NumberInput value={doc.docDiscount} onChange={(v) => set({ docDiscount: v })} />
                  <select className="in" style={{ width: 54, padding: '6px 4px' }} value={doc.docDiscountType || 'percent'} onChange={(e) => set({ docDiscountType: e.target.value })} aria-label="Discount type"><option value="percent">%</option><option value="amount">$</option></select></div></Field>
                <Field label="Delivery / freight" hint={`Taxed like the goods`}><NumberInput value={doc.shipping} onChange={(v) => set({ shipping: v })} /></Field>
                <Field label="Currency"><Select value={doc.currency} onChange={(v) => set({ currency: v })} options={[...new Set([currency, ...CURRENCIES])]} /></Field>
                <Field label="Cash rounding"><Select value={String(doc.rounding || 0)} onChange={(v) => set({ rounding: Number(v) })} options={[['0', 'None'], ['0.05', 'To 5 cents'], ['0.1', 'To 10 cents'], ['1', 'To the dollar']]} /></Field>
              </div>}
            </div>
            <div style={{ padding: '6px 18px 16px' }}>
              <div className="totals">
                <div><span className="muted">Subtotal</span><Money value={totals.subtotal} currency={doc.currency} /></div>
                {totals.discount > 0 && <div><span className="muted">Discount</span><span>−<Money value={totals.discount} currency={doc.currency} /></span></div>}
                {totals.shipping > 0 && <div><span className="muted">Delivery</span><Money value={totals.shipping} currency={doc.currency} /></div>}
                <div><span className="muted">{data.taxName}{doc.inclusive ? ' (included)' : ''}</span><Money value={totals.tax} currency={doc.currency} /></div>
                {totals.rounding ? <div><span className="muted">Rounding</span><Money value={totals.rounding} currency={doc.currency} /></div> : null}
                <div className="grand"><span>Total</span><Money value={totals.total} currency={doc.currency} /></div>
                {live && doc.type === 'invoice' && (live.paid > 0 || live.credited > 0) && <div><span className="muted">Still owing</span><b><Money value={live.balance} currency={doc.currency} /></b></div>}
              </div>
            </div>
          </section>

          <section className="card pad" aria-label="Notes">
            <div className="grid2">
              <Field label="Notes (printed)"><Text value={doc.notes} onChange={(v) => set({ notes: v })} placeholder="A thank-you, job details…" /></Field>
              <Field label="Terms (printed)"><Text value={doc.terms} onChange={(v) => set({ terms: v })} /></Field>
            </div>
            <Field label="Private note (not printed)" className="" ><Input value={doc.privateNote} onChange={(v) => set({ privateNote: v })} /></Field>
            {existing && doc.type === 'quote' && !doc.convertedTo && <div className="row" style={{ marginTop: 12 }}>
              <span className="muted">Customer said:</span>
              <button type="button" className="btn sm" onClick={() => setQuoteStatus('accepted')}><Icon name="check" size={14} />Yes, accepted</button>
              <button type="button" className="btn sm" onClick={() => setQuoteStatus('declined')}><Icon name="x" size={14} />No, declined</button>
            </div>}
            {existing && !doc.cancelled && <div className="row" style={{ marginTop: 12 }}>
              <button type="button" className="btn sm" onClick={() => go(`invoice/new?copy=${existing.id}`)}><Icon name="copy" size={14} />Duplicate</button>
              {doc.type === 'invoice' && <button type="button" className="btn sm" onClick={() => go(`invoice/new?type=credit&for=${existing.id}`)}><Icon name="undo" size={14} />Make a credit note</button>}
              <button type="button" className="btn sm danger" onClick={cancel}><Icon name="ban" size={14} />Cancel {TYPE_NAME[doc.type].toLowerCase()}</button>
            </div>}
            {live && doc.type === 'invoice' && live.paid > 0 && <PaymentsOn docId={live.id} />}
          </section>
        </div>

        <div style={{ position: 'sticky', top: 80 }}>
          <Paper doc={doc} settings={settings} totals={totals} paid={live?.paid || 0} credited={live?.credited || 0} />
          {existing && <p className="muted small no-print" style={{ marginTop: 8 }}>Created {shortDate(existing.createdAt?.slice(0, 10))} · last changed {shortDate(existing.updatedAt?.slice(0, 10))}</p>}
        </div>
      </div>
      {paying && live && <ReceivePayment start={{ customerId: live.customerId, documentId: live.id }} onClose={() => setPaying(false)} />}
      {newClient && <ClientForm start={newClient} onClose={() => setNewClient(null)} onSaved={(c) => { setNewClient(null); setClientText(c.name); set({ customerId: c.id, customer: snapshot(c) }); }} />}
      {confirmUi}
    </>
  );
}

function strip(d) { const { totals, paid, credited, balance, status, total, ...rest } = d; void totals; void paid; void credited; void balance; void status; void total; return rest; }

function PaymentsOn({ docId }) {
  const { payments = [] } = useData();
  const list = payments.filter((p) => (p.allocations || []).some((a) => a.documentId === docId));
  if (!list.length) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <div className="muted small" style={{ fontWeight: 600 }}>Payments</div>
      {list.map((p) => <div key={p.id} className="row small"><span>{shortDate(p.date)} · {p.method} · {p.number}</span><span className="spacer" /><b><Money value={r2(p.allocations.find((a) => a.documentId === docId)?.amount)} /></b></div>)}
    </div>
  );
}
