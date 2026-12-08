// Riyeser Invoices - address, tax number and bank fields, in the country's own words
// (Suburb, State/Territory, Postcode, ABN and BSB for Australia).
import { Field, Input, Select } from './ui.jsx';
import { countryOf, addressOf } from '../../shared/countries.mjs';
import { taxIdProblem, bsbProblem, postcodeProblem, formatAbn, formatBsb } from '../../shared/validate.mjs';

export function AddressFields({ country, value = {}, onChange }) {
  const a = addressOf(country);
  const set = (k) => (v) => onChange({ ...value, [k]: v });
  return (
    <>
      <Field label="Street address"><Input value={value.street} onChange={set('street')} placeholder={a.example ? `e.g. ${a.example.split(',')[0]}` : ''} autoComplete="street-address" /></Field>
      <div className="grid3">
        <Field label={a.town}><Input value={value.town} onChange={set('town')} /></Field>
        <Field label={a.region}>
          {a.regions.length
            ? <Select value={value.region} onChange={set('region')} options={[['', `Choose…`], ...a.regions.map(([k, n]) => [k, `${k} – ${n}`])]} />
            : <Input value={value.region} onChange={set('region')} />}
        </Field>
        {a.postcode && <Field label={a.postcode} error={postcodeProblem(a.postcodePattern, value.postcode, a.postcode)}><Input value={value.postcode} onChange={set('postcode')} placeholder={a.postcodeHint} /></Field>}
      </div>
    </>
  );
}

export default function BusinessFields({ country, value = {}, onChange, compact }) {
  const c = countryOf(country); const a = addressOf(country);
  const set = (k) => (v) => onChange({ ...value, [k]: v });
  const taxErr = taxIdProblem(country, value.taxId);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="grid2">
        <Field label="Business name"><Input value={value.name} onChange={set('name')} placeholder={country === 'AU' ? 'e.g. Coral Coast Plumbing Pty Ltd' : 'Your business name'} /></Field>
        <Field label={c.taxId} error={taxErr} hint={country === 'AU' ? '11 digits; checked as you type' : ''}>
          <Input value={value.taxId} onChange={set('taxId')} onBlur={() => country === 'AU' && !taxErr && onChange({ ...value, taxId: formatAbn(value.taxId) })} placeholder={c.taxIdHint} />
        </Field>
      </div>
      <AddressFields country={country} value={value} onChange={onChange} />
      {!compact && <div className="grid2">
        <Field label="Phone"><Input value={value.phone} onChange={set('phone')} placeholder={a.phoneHint} type="tel" /></Field>
        <Field label="Email"><Input value={value.email} onChange={set('email')} placeholder="accounts@yourbusiness.com" type="email" /></Field>
      </div>}
    </div>
  );
}

export function BankFields({ country, value = {}, onChange }) {
  const c = countryOf(country);
  const set = (k) => (v) => onChange({ ...value, [k]: v });
  const au = country === 'AU';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="grid2">
        <Field label="Account name"><Input value={value.accountName} onChange={set('accountName')} /></Field>
        <Field label="Bank"><Input value={value.bankName} onChange={set('bankName')} placeholder={au ? 'e.g. Commonwealth Bank' : ''} /></Field>
      </div>
      <div className="grid2">
        <Field label={c.bankCode} error={au ? bsbProblem(value.bsb) : ''}>
          <Input value={value.bsb} onChange={set('bsb')} onBlur={() => au && !bsbProblem(value.bsb) && onChange({ ...value, bsb: formatBsb(value.bsb) })} placeholder={au ? '062-000' : ''} />
        </Field>
        <Field label="Account number"><Input value={value.account} onChange={set('account')} /></Field>
      </div>
      {au && <Field label="PayID (optional)" hint="Your email, mobile or ABN registered with your bank."><Input value={value.payId} onChange={set('payId')} /></Field>}
      <Field label="Other ways to pay (optional)" hint={c.payHint}><Input value={value.other} onChange={set('other')} /></Field>
    </div>
  );
}
