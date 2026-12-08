// Riyeser Invoices - Income Tax: an estimate of the year's tax on the business profit.
// Australia: resident rates + Medicare levy (sole trader) or the company rate.
import { useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar } from '../app.jsx';
import { useData } from '../data.jsx';
import { Money, Select, Field, NumberInput, Check } from '../parts/ui.jsx';
import { profitAndLoss, auIncomeTax, AU_TAX_YEARS } from '../../shared/reports.mjs';
import { financialYears } from '../../shared/dates.mjs';

export default function IncomeTax() {
  const data = useData();
  const { country, today, settings, saveSettings } = data;
  const fys = financialYears(today, country.fyStartMonth, 3).filter((f) => country.code !== 'AU' || AU_TAX_YEARS.includes(f.key));
  const [year, setYear] = useState(fys[0]?.key);
  const [kind, setKind] = useState(settings.structure || 'sole');
  const [other, setOther] = useState(''); const [ded, setDed] = useState('');
  const [baseRate, setBaseRate] = useState(true);
  if (country.code !== 'AU') {
    return <><PageBar title="Income Tax" /><section className="card pad"><h2 style={{ fontSize: 17 }}>Income tax rules for {country.name} aren&apos;t built in yet</h2>
      <p className="muted">Riyeser Invoices estimates Australian income tax so far; more countries are on the way. Your profit for the year is under Reports → Profit &amp; loss, ready for your accountant.</p></section></>;
  }
  const fy = fys.find((f) => f.key === year) || fys[0];
  const pl = profitAndLoss(data, fy);
  const est = auIncomeTax({ kind, profit: pl.profit, otherIncome: Number(other) || 0, deductions: Number(ded) || 0, year: fy.key, baseRate });
  return (
    <>
      <PageBar title="Income Tax" meta={fy.label}>
        <div style={{ width: 200 }}><Select value={year} onChange={setYear} aria-label="Financial year" options={fys.map((f) => [f.key, f.label])} /></div>
      </PageBar>
      <div className="tabs">{[['sole', 'Sole trader'], ['company', 'Company (Pty Ltd)']].map(([k, l]) => <button key={k} type="button" className={`tab ${kind === k ? 'on' : ''}`} onClick={() => { setKind(k); saveSettings({ structure: k }); }}>{l}</button>)}</div>
      <div className="grid2">
        <section className="card pad">
          <h2 style={{ fontSize: 16 }}>Your business this year</h2>
          <table className="list" style={{ marginTop: 8 }}><tbody>
            <tr><td>Sales (before GST)</td><td className="num"><Money value={pl.income} /></td></tr>
            <tr><td>Purchases and expenses (before GST)</td><td className="num">−<Money value={pl.purchases + pl.expenses} /></td></tr>
            <tr><td><b>Business profit</b></td><td className="num"><b><Money value={pl.profit} /></b></td></tr>
          </tbody></table>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
            {kind === 'sole' && <Field label="Other income (wages, interest…)"><NumberInput value={other} onChange={setOther} min="0" /></Field>}
            <Field label="Other deductions not entered as expenses"><NumberInput value={ded} onChange={setDed} min="0" /></Field>
            {kind === 'company' && <Check checked={baseRate} onChange={setBaseRate}>Base rate entity (turnover under $50 million, mostly trading income): 25%. Untick for 30%.</Check>}
          </div>
        </section>
        <section className="card pad">
          <h2 style={{ fontSize: 16 }}>Estimated tax for {fy.label}</h2>
          <table className="list" style={{ marginTop: 8 }}><tbody>
            <tr><td>Taxable income</td><td className="num"><Money value={est.taxable} /></td></tr>
            <tr><td>{kind === 'company' ? `Company tax (${Math.round(est.rate * 100)}%)` : 'Income tax (resident rates)'}</td><td className="num"><Money value={est.incomeTax} /></td></tr>
            {kind === 'sole' && <tr><td>Medicare levy (2%)</td><td className="num"><Money value={est.medicare} /></td></tr>}
            <tr><td><b>Estimated total</b></td><td className="num"><b><Money value={est.total} /></b></td></tr>
          </tbody></table>
          <div className="notice" style={{ marginTop: 12 }}><Icon name="info" /><span>An estimate, not tax advice. {kind === 'sole' ? 'It leaves out tax offsets, the low-income Medicare reduction, the Medicare levy surcharge, HELP repayments and PAYG instalments already paid.' : 'It leaves out franking, losses carried forward and PAYG instalments already paid.'} Check it with your accountant or the ATO.</span></div>
        </section>
      </div>
    </>
  );
}
