// Riyeser Invoices - the document as it prints (and as the live preview shows it).
import { money, amountWords } from '../../shared/money.mjs';
import { shortDate } from '../../shared/dates.mjs';
import { countryOf, addressOf } from '../../shared/countries.mjs';

const addressLines = (x = {}, country) => {
  const a = addressOf(country);
  const town = [x.town, x.region, x.postcode].filter(Boolean).join(a.postcode && country === 'AU' ? ' ' : ', ');
  return [x.street, town].filter(Boolean);
};

export default function Paper({ doc, settings, totals, paid = 0, credited = 0 }) {
  const country = settings.country || 'AU';
  const c = countryOf(country);
  const biz = settings.business || {};
  const bank = settings.bank || {};
  const cur = doc.currency || settings.currency || c.currency;
  const home = settings.currency || c.currency;
  const m = (n) => money(n, cur, home);
  const tax = settings.taxName || c.tax;
  const registered = !!biz.taxId;
  const title = doc.type === 'quote' ? 'Quote' : doc.type === 'credit' ? 'Credit Note' : (registered && totals.tax > 0 ? c.invoiceTitle : 'Invoice');
  const showTax = (doc.lines || []).some((l) => Number(l.taxRate)) || totals.tax > 0;
  const due = Math.max(0, totals.total - paid - credited);
  const cust = doc.customer || {};
  return (
    <div className="paper" style={{ '--doc-accent': settings.look?.accent || '#0b5cff' }}>
      <div className="ph">
        <div className="from">
          {settings.look?.logo && <img className="logo" src={settings.look.logo} alt="" />}
          <div><b>{biz.name || 'Your business'}</b></div>
          {addressLines(biz, country).map((l) => <div key={l}>{l}</div>)}
          {biz.phone && <div>{biz.phone}</div>}{biz.email && <div>{biz.email}</div>}
          {biz.taxId && <div>{c.taxId} {biz.taxId}</div>}
        </div>
        <div style={{ textAlign: 'right' }}>
          <h1>{title}</h1>
          <div style={{ marginTop: 8 }}><b>{doc.number || '(number on save)'}</b></div>
          <div>Date: {shortDate(doc.date)}</div>
          {doc.type === 'invoice' && doc.dueDate && <div>Due: {shortDate(doc.dueDate)}</div>}
          {doc.type === 'quote' && doc.validUntil && <div>Valid until: {shortDate(doc.validUntil)}</div>}
          {doc.reference && <div>Reference: {doc.reference}</div>}
          {doc.cancelled && <div className="stamp cancelled" style={{ marginTop: 10 }}>CANCELLED</div>}
          {!doc.cancelled && doc.type === 'invoice' && totals.total > 0 && due <= 0.004 && paid > 0 && <div className="stamp paid" style={{ marginTop: 10 }}>PAID</div>}
        </div>
      </div>
      <div className="parties">
        <div>
          <div className="lab">{doc.type === 'quote' ? 'Quote for' : 'Bill to'}</div>
          <b>{cust.name || '—'}</b>
          {cust.contact && <div>Attn: {cust.contact}</div>}
          {addressLines(cust, cust.country || country).map((l) => <div key={l}>{l}</div>)}
          {cust.taxId && <div>{c.taxId} {cust.taxId}</div>}
          {cust.email && <div>{cust.email}</div>}
        </div>
        {doc.shipTo?.street && <div><div className="lab">Ship to</div>{addressLines(doc.shipTo, country).map((l) => <div key={l}>{l}</div>)}</div>}
        {doc.type === 'credit' && doc.creditForNumber && <div><div className="lab">Credit for</div><b>{doc.creditForNumber}</b></div>}
      </div>
      <table>
        <thead><tr><th>Description</th><th className="r">Qty</th><th className="r">Price</th>{(doc.lines || []).some((l) => Number(l.discount)) && <th className="r">Disc.</th>}{showTax && <th className="r">{tax}</th>}<th className="r">Amount</th></tr></thead>
        <tbody>
          {(doc.lines || []).filter((l) => l.name || l.description || Number(l.price)).map((l, i) => {
            const amt = (Number(l.qty) || 0) * (Number(l.price) || 0);
            const off = l.discountType === 'amount' ? Number(l.discount) || 0 : amt * (Number(l.discount) || 0) / 100;
            return (
              <tr key={l.key || i}>
                <td><b>{l.name}</b>{l.description && <div style={{ whiteSpace: 'pre-wrap', color: '#4b5568' }}>{l.description}</div>}</td>
                <td className="r">{l.qty}{l.unit ? ` ${l.unit}` : ''}</td>
                <td className="r">{m(l.price)}</td>
                {(doc.lines || []).some((x) => Number(x.discount)) && <td className="r">{Number(l.discount) ? (l.discountType === 'amount' ? m(l.discount) : `${l.discount}%`) : ''}</td>}
                {showTax && <td className="r">{Number(l.taxRate) ? `${l.taxRate}%` : 'Free'}</td>}
                <td className="r">{m(amt - off)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="ptotals">
        <div><span>Subtotal{doc.inclusive ? ` (incl. ${tax})` : ''}</span><span>{m(totals.subtotal)}</span></div>
        {totals.discount > 0 && <div><span>Discount</span><span>−{m(totals.discount)}</span></div>}
        {totals.shipping > 0 && <div><span>Delivery</span><span>{m(totals.shipping)}</span></div>}
        {!doc.inclusive && showTax && totals.taxes.filter((t) => t.tax).map((t) => <div key={t.rate}><span>{tax} {t.rate}%</span><span>{m(t.tax)}</span></div>)}
        {totals.rounding ? <div><span>Rounding</span><span>{m(totals.rounding)}</span></div> : null}
        <div className="g"><span>{doc.type === 'quote' ? 'Total' : doc.type === 'credit' ? 'Credit total' : 'Total'} ({cur})</span><span>{m(totals.total)}</span></div>
        {doc.inclusive && showTax && <div style={{ color: '#4b5568' }}><span>Total includes {tax} of</span><span>{m(totals.tax)}</span></div>}
        {doc.type === 'invoice' && (paid > 0 || credited > 0) && <>
          {paid > 0 && <div><span>Paid</span><span>−{m(paid)}</span></div>}
          {credited > 0 && <div><span>Credited</span><span>−{m(credited)}</span></div>}
          <div className="g"><span>Total Due ({cur})</span><span>{m(due)}</span></div>
        </>}
      </div>
      {settings.look?.amountWords && <p style={{ marginTop: 10 }}><i>{amountWords(totals.total, cur)}</i></p>}
      <div className="foot">
        <div>
          {doc.type === 'invoice' && (bank.account || bank.payId || bank.other) && <>
            <div className="lab">How to pay</div>
            {bank.accountName && <div>Account name: {bank.accountName}</div>}
            {bank.bankName && <div>Bank: {bank.bankName}</div>}
            {bank.bsb && <div>{c.bankCode}: {bank.bsb}</div>}
            {bank.account && <div>Account: {bank.account}</div>}
            {bank.payId && <div>PayID: {bank.payId}</div>}
            {bank.other && <div>{bank.other}</div>}
            <div>Reference: {doc.number}</div>
          </>}
        </div>
        <div>
          {doc.notes && <><div className="lab">Notes</div><div style={{ whiteSpace: 'pre-wrap' }}>{doc.notes}</div></>}
          {doc.terms && <><div className="lab" style={{ marginTop: 8 }}>Terms</div><div style={{ whiteSpace: 'pre-wrap' }}>{doc.terms}</div></>}
        </div>
      </div>
      {settings.look?.footer && <p style={{ marginTop: 20, textAlign: 'center', color: '#6b7590' }}>{settings.look.footer}</p>}
    </div>
  );
}
