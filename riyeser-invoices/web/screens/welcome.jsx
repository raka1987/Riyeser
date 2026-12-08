// Riyeser Invoices - first run: country, kind of business, then details (both optional).
import { useState } from 'react';
import Icon from '../parts/icons.jsx';
import { Select } from '../parts/ui.jsx';
import { useData, toast } from '../data.jsx';
import { COUNTRIES, FEATURED, countryOf, addressOf, DEFAULT_COUNTRY } from '../../shared/countries.mjs';
import { taxIdProblem, bsbProblem, formatAbn, formatBsb, postcodeProblem } from '../../shared/validate.mjs';
import { BUSINESS_TYPES } from '../../shared/business.mjs';
import BusinessFields, { BankFields } from '../parts/business-fields.jsx';

const guessCountry = () => {
  const region = (navigator.language || '').split('-')[1]?.toUpperCase();
  return COUNTRIES.some((c) => c.code === region && region !== 'US') ? region : DEFAULT_COUNTRY;
};

export default function Welcome() {
  const { saveSettings } = useData();
  const [step, setStep] = useState(0);
  const [country, setCountry] = useState(guessCountry);
  const [type, setType] = useState('trades');
  const [biz, setBiz] = useState({ name: '' });
  const [bank, setBank] = useState({});
  const [saving, setSaving] = useState(false);
  const c = countryOf(country);
  const a = addressOf(country);

  const finish = async (skip = false) => {
    const problems = skip ? [] : [taxIdProblem(country, biz.taxId), postcodeProblem(a.postcodePattern, biz.postcode, a.postcode), country === 'AU' ? bsbProblem(bank.bsb) : ''].filter(Boolean);
    if (problems.length) { toast(problems[0], 'bad'); return; }
    setSaving(true);
    try {
      const business = { ...biz, name: biz.name?.trim() || 'My Business', taxId: country === 'AU' ? formatAbn(biz.taxId) : biz.taxId };
      await saveSettings({
        setupDone: true, country, currency: c.currency, businessType: type,
        business, bank: country === 'AU' ? { ...bank, bsb: formatBsb(bank.bsb) } : bank,
        invoice: { dueDays: 14, taxRate: c.rates[0], inclusive: false, terms: 'Payment is due within 14 days of the invoice date.' },
      });
    } catch (e) { toast(e.message, 'bad'); setSaving(false); }
  };

  return (
    <div className="welcome-wrap">
      <div className="card welcome">
        <aside className="w-side">
          <div className="w-logo">
            <img className="wm" src="/assets/riyeser-wordmark.svg" alt="Riyeser" width="103" height="32" />
            <div className="row"><img src="/assets/invoices-icon.svg" alt="" width="40" height="40" /><b style={{ fontSize: 17, color: '#0f1d3d' }}>Invoices</b></div>
          </div>
          <div>
            <h1>Let&apos;s get you invoicing.</h1>
            <p style={{ color: '#c9d3ea', margin: '10px 0 0' }}>{step === 0 ? "Two quick choices and you're in." : 'All optional: fill in what you have now.'} You can change any of this later in Settings.</p>
          </div>
          <ol className="w-steps">
            <li className="on"><span>1</span>Your country</li>
            <li className="on"><span>2</span>Your kind of business</li>
            <li className={step >= 1 ? 'on' : ''}><span>3</span>Business details</li>
            <li className={step >= 2 ? 'on' : ''}><span>4</span>Bank details (optional)</li>
          </ol>
          <div className="w-safe"><Icon name="shield" /><div><b>Your data stays on this PC</b>Works offline. No account needed to start. Daily backups you control.</div></div>
        </aside>

        <div className="w-main">
          {step === 0 && <>
            <section>
              <h2>1 · Where is your business?</h2>
              <p className="w-sub">Sets your currency, tax, tax number, address fields and financial year.</p>
              <div className="choices" role="radiogroup" aria-label="Country">
                {FEATURED.map((code) => {
                  const x = countryOf(code); const on = country === code;
                  return (
                    <button key={code} type="button" role="radio" aria-checked={on} className={`choice ${on ? 'on' : ''}`} onClick={() => setCountry(code)}>
                      {code === DEFAULT_COUNTRY && <span className="default">Default</span>}
                      <span className="top-line"><span style={{ fontSize: 22 }}>{x.flag}</span><b>{x.name}</b><span className="radio">{on && <Icon name="check" size={13} />}</span></span>
                      <span className="meta">{x.currency} · {x.tax} {x.rates[0]}% · {x.taxId}</span>
                    </button>
                  );
                })}
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <span className="muted">Somewhere else?</span>
                <div style={{ width: 280 }}>
                  <Select value={FEATURED.includes(country) ? '' : country} onChange={(v) => setCountry(v || DEFAULT_COUNTRY)} aria-label="Another country"
                    options={[['', 'Choose a country…'], ...COUNTRIES.filter((x) => !FEATURED.includes(x.code)).map((x) => [x.code, x.name])]} />
                </div>
              </div>
              <div className="facts">
                <div><span>Currency</span><b>{c.currency}</b></div>
                <div><span>Tax</span><b>{c.tax} {c.rates[0]}%{c.taxReturn ? ` · ${c.taxReturn}` : ''}</b></div>
                <div><span>Tax number</span><b>{c.taxId}</b></div>
                <div><span>Financial year</span><b>{c.fyLabel}</b></div>
              </div>
            </section>
            <section>
              <h2>2 · What kind of business do you run?</h2>
              <p className="w-sub">We&apos;ll show the screens you need and tuck the rest away. Nothing is deleted; change it any time.</p>
              <div className="choices">
                {BUSINESS_TYPES.map((t) => (
                  <button key={t.id} type="button" className={`choice ${type === t.id ? 'on' : ''}`} aria-pressed={type === t.id} onClick={() => setType(t.id)}>
                    <b style={{ color: 'var(--ink)' }}>{t.label}</b><span className="meta">{t.hint}</span>
                  </button>
                ))}
              </div>
            </section>
          </>}

          {step === 1 && <section>
            <h2>Your business details</h2>
            <p className="w-sub">These print on every invoice. Leave the tax number blank if you aren&apos;t registered for {c.tax}.</p>
            <BusinessFields country={country} value={biz} onChange={setBiz} />
          </section>}

          {step === 2 && <section>
            <h2>How customers pay you</h2>
            <p className="w-sub">Printed at the bottom of your invoices. Optional: add it later in Settings.</p>
            <BankFields country={country} value={bank} onChange={setBank} />
          </section>}

          <div className="w-foot">
            {step === 0
              ? <button type="button" className="btn ghost" onClick={() => finish(true)} disabled={saving}>Skip for now ({c.name})</button>
              : <button type="button" className="btn" onClick={() => setStep(step - 1)}><Icon name="left" /> Back</button>}
            <div className="row">
              {step === 2 && <button type="button" className="btn ghost" onClick={() => finish(true)} disabled={saving}>Skip, add later</button>}
              {step < 2
                ? <button type="button" className="btn pri" onClick={() => setStep(step + 1)}>Continue <Icon name="arrow" /></button>
                : <button type="button" className="btn pri" onClick={() => finish(false)} disabled={saving}>{saving ? 'Saving…' : 'Start invoicing'} <Icon name="arrow" /></button>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
