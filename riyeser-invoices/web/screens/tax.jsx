// Riyeser Invoices - GST Returns (VAT Returns...): the worksheet for each period.
// Australia: BAS labels G1, 1A, G11 and 1B, by quarter or month.
import { useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar, go } from '../app.jsx';
import { useData } from '../data.jsx';
import { Money, Select } from '../parts/ui.jsx';
import { taxReturn } from '../../shared/reports.mjs';
import { periods } from '../../shared/dates.mjs';

export default function TaxReturns() {
  const data = useData();
  const { country, taxName: tw, today, settings, saveSettings } = data;
  const au = country.code === 'AU';
  const [kind, setKind] = useState(settings.taxPeriod || 'quarter');
  const list = periods(kind, today, kind === 'month' ? 12 : 8);
  const [key, setKey] = useState(list[0].key);
  const p = list.find((x) => x.key === key) || list[0];
  const r = taxReturn(data, p);
  const rows = [
    [au ? 'G1' : '', `Total sales (including ${tw})`, r.G1, `${r.invoices} invoices and credit notes`],
    [au ? '1A' : '', `${tw} on sales`, r.A1, '', true],
    [au ? 'G11' : '', `Purchases and expenses (including ${tw})`, r.G11, `${r.bills} bills and expenses`],
    [au ? '1B' : '', `${tw} on purchases`, r.B1, '', true],
  ];
  return (
    <>
      <PageBar title={`${tw} Returns`} meta={p.label}>
        <button type="button" className="btn" onClick={() => window.print()}><Icon name="print" />Print</button>
      </PageBar>
      <div className="card pad row no-print">
        <div className="tabs">{[['quarter', au ? 'Quarterly BAS' : 'By quarter'], ['month', au ? 'Monthly BAS' : 'By month']].map(([k, l]) => <button key={k} type="button" className={`tab ${kind === k ? 'on' : ''}`} onClick={() => { setKind(k); setKey(periods(k, today, 1)[0].key); saveSettings({ taxPeriod: k }); }}>{l}</button>)}</div>
        <span className="muted">Period</span><div style={{ width: 220 }}><Select value={p.key} onChange={setKey} options={list.map((x) => [x.key, x.label])} /></div>
        <span className="muted small">Amounts in {data.currency}</span>
      </div>
      <div className="grid4">
        <div className="card tile"><div><div className="lbl">{tw} on sales</div><div className="val"><Money value={r.A1} /></div></div></div>
        <div className="card tile"><div><div className="lbl">{tw} credits on purchases</div><div className="val"><Money value={r.B1} /></div></div></div>
        <div className="card tile"><div><div className="lbl">{r.net >= 0 ? `${tw} to pay` : `${tw} refund due to you`}</div><div className="val" style={{ color: r.net < 0 ? 'var(--ok)' : undefined }}><Money value={Math.abs(r.net)} /></div></div></div>
      </div>
      <section className="card">
        <table className="list">
          <thead><tr>{au && <th style={{ width: 70 }}>BAS</th>}<th>Line</th><th className="num">{p.label}</th></tr></thead>
          <tbody>
            {rows.map(([lab, text, val, note, strong]) => <tr key={text}>{au && <td><b>{lab}</b></td>}<td>{strong ? <b>{text}</b> : text}{note && <div className="muted small">{note}</div>}</td><td className="num">{strong ? <b><Money value={val} /></b> : <Money value={val} />}</td></tr>)}
            <tr>{au && <td><b>1A−1B</b></td>}<td><b>{r.net >= 0 ? `${tw} to pay` : `${tw} refund`}</b></td><td className="num"><b><Money value={Math.abs(r.net)} /></b></td></tr>
          </tbody>
        </table>
      </section>
      <div className="notice"><Icon name="info" /><span>
        {au ? 'A worksheet to help you fill in your BAS: it isn\'t lodged for you. Check it with your accountant or registered BAS agent, then lodge through ATO Online services or your agent. '
          : `A summary to help you fill in your ${country.taxReturn}: it isn't filed for you. Check it with your accountant first. `}
        Only bills and expenses you&apos;ve entered are counted: add any missing ones under <button type="button" className="linkbtn" onClick={() => go('purchases')}>Purchases</button> or <button type="button" className="linkbtn" onClick={() => go('expenses')}>Expenses</button>.
      </span></div>
    </>
  );
}
