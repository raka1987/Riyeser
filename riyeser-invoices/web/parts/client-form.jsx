// Riyeser Invoices - adding or changing a client (also used for suppliers).
import { useState } from 'react';
import { Modal, Field, Input, NumberInput, Text, Select } from './ui.jsx';
import { AddressFields } from './business-fields.jsx';
import { useData, toast } from '../data.jsx';
import { COUNTRIES, countryOf, addressOf } from '../../shared/countries.mjs';
import { taxIdProblem, formatAbn } from '../../shared/validate.mjs';

export default function ClientForm({ start = {}, kind = 'customers', onClose, onSaved }) {
  const { settings, save } = useData();
  const [c, setC] = useState({ country: settings.country || 'AU', ...start });
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setC((x) => ({ ...x, [k]: v }));
  const cc = countryOf(c.country); const a = addressOf(c.country);
  const taxErr = taxIdProblem(c.country, c.taxId);
  const word = kind === 'suppliers' ? 'supplier' : 'client';
  const submit = async () => {
    if (!c.name?.trim()) { toast(`Type the ${word}'s name`, 'bad'); return; }
    if (taxErr) { toast(taxErr, 'bad'); return; }
    setBusy(true);
    try {
      const out = await save(kind, { ...c, name: c.name.trim(), taxId: c.country === 'AU' ? formatAbn(c.taxId) : c.taxId });
      toast(`${out.name} saved`); onSaved?.(out); if (!onSaved) onClose();
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };
  return (
    <Modal title={c.id ? c.name : `New ${word}`} onClose={onClose} wide
      footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button><button type="button" className="btn pri" onClick={submit} disabled={busy}>Save {word}</button></>}>
      <div className="grid2">
        <Field label="Name"><Input value={c.name} onChange={set('name')} autoFocus /></Field>
        <Field label="Contact person (optional)"><Input value={c.contact} onChange={set('contact')} /></Field>
      </div>
      <div className="grid3">
        <Field label="Email"><Input type="email" value={c.email} onChange={set('email')} /></Field>
        <Field label="Phone"><Input type="tel" value={c.phone} onChange={set('phone')} placeholder={a.phoneHint} /></Field>
        <Field label={cc.taxId} error={taxErr}><Input value={c.taxId} onChange={set('taxId')} placeholder={cc.taxIdHint} /></Field>
      </div>
      <Field label="Country"><Select value={c.country} onChange={(v) => setC((x) => ({ ...x, country: v, region: '' }))} options={COUNTRIES.map((x) => [x.code, x.name])} /></Field>
      <AddressFields country={c.country} value={c} onChange={setC} />
      {kind === 'customers' && <div className="grid3">
        <Field label="Pays within (days)" hint={`Blank: ${settings.invoice?.dueDays ?? 14} days`}><NumberInput value={c.dueDays} onChange={set('dueDays')} min="0" /></Field>
        <Field label="Credit limit (optional)"><NumberInput value={c.creditLimit} onChange={set('creditLimit')} min="0" /></Field>
        <Field label="Opening balance (owed when you started)"><NumberInput value={c.opening} onChange={set('opening')} min="0" /></Field>
      </div>}
      <Field label="Notes (private)"><Text value={c.notes} onChange={set('notes')} rows={2} /></Field>
    </Modal>
  );
}
