// Riyeser Invoices - Quotes: where every quote is (draft, waiting, accepted,
// declined, invoiced), what ends soon, and the next step on each.
import { useMemo, useState } from 'react';
import Icon from '../parts/icons.jsx';
import { PageBar, go } from '../app.jsx';
import { useData, toast } from '../data.jsx';
import { Money, Pill, Select, Empty } from '../parts/ui.jsx';
import { shortDate, daysBetween, financialYears, inRange } from '../../shared/dates.mjs';
import { r2, money } from '../../shared/money.mjs';
import { useNarrow } from '../parts/narrow.jsx';

const STAGES = [['draft', 'Draft', 'Not sent yet'], ['sent', 'Waiting for the customer', ''], ['accepted', 'Accepted', 'Ready to invoice'], ['declined', 'Declined', ''], ['invoiced', 'Invoiced', '']];
const strip = ({ totals, paid, credited, balance, status, total, ...rest }) => { void totals; void paid; void credited; void balance; void status; void total; return rest; };

export function quoteWinRate(quotes) {
  const decided = quotes.filter((q) => ['accepted', 'invoiced', 'declined', 'expired'].includes(q.status));
  const won = decided.filter((q) => ['accepted', 'invoiced'].includes(q.status));
  return { won: won.length, decided: decided.length, pct: decided.length ? Math.round((won.length / decided.length) * 100) : null };
}

export default function Quotes() {
  const narrow = useNarrow();
  const { docs, today, country, currency, save, settings } = useData();
  const fys = financialYears(today, country.fyStartMonth, 4);
  const [tab, setTab] = useState('');
  const [q, setQ] = useState('');
  const [year, setYear] = useState('');
  const quotes = useMemo(() => docs.filter((d) => d.type === 'quote' && !d.cancelled && (!year || inRange(d.date, fys.find((f) => f.key === year)))), [docs, year, fys]);
  const of = (st) => quotes.filter((x) => (st === 'declined' ? ['declined', 'expired'].includes(x.status) : x.status === st));
  const sum = (list) => r2(list.reduce((s, x) => s + x.total, 0));
  const waiting = of('sent');
  const endingSoon = waiting.filter((x) => x.validUntil && daysBetween(today, x.validUntil) <= 7).sort((a, b) => a.validUntil.localeCompare(b.validUntil));
  const rate = quoteWinRate(quotes);
  const open = [...of('draft'), ...waiting, ...of('accepted')];
  const rows = (tab ? of(tab) : quotes).filter((x) => !q || `${x.number} ${x.customer?.name || ''} ${(x.lines || []).map((l) => l.name).join(' ')} ${x.reference || ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.number || '').localeCompare(a.number || ''));

  const mark = async (x, quoteStatus) => { await save('documents', { ...strip(x), quoteStatus, decidedOn: today }); toast(`${x.number} marked ${quoteStatus}`); };
  const followUp = async (x) => {
    const to = x.customer?.email || '';
    const body = `Hi ${x.customer?.contact || x.customer?.name || ''},\n\nJust following up on quote ${x.number} for ${money(x.total, x.currency || currency)}${x.validUntil ? `, valid until ${shortDate(x.validUntil)}` : ''}. Let me know if you'd like to go ahead or have any questions.\n\nThanks,\n${settings.business?.name || ''}`;
    window.location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(`Quote ${x.number}`)}&body=${encodeURIComponent(body)}`;
    await save('documents', { ...strip(x), followedUp: today });
  };
  const label = (x) => {
    if (x.status === 'invoiced') return `Invoiced · ${x.convertedNumber || ''}`;
    if (x.status === 'sent' && x.validUntil) { const d = daysBetween(today, x.validUntil); if (d <= 7) return d === 0 ? 'Ends today' : `Ends in ${d} day${d === 1 ? '' : 's'}`; }
    return undefined;
  };
  const tone = (x) => (x.status === 'sent' && x.validUntil && daysBetween(today, x.validUntil) <= 7 ? 'overdue' : x.status);

  if (narrow) {
    return (
      <>
        <PageBar title="Quotes" meta={<>{waiting.length} waiting · <Money value={sum(waiting)} /></>}>
          <button type="button" className="btn pri sm" onClick={() => go('invoice/new?type=quote')}><Icon name="plus" size={16} />New</button>
        </PageBar>
        <div className="chips">
          <button type="button" className={`chip ${!tab ? 'on' : ''}`} onClick={() => setTab('')}>All {quotes.length}</button>
          {[['sent', 'Waiting'], ['accepted', 'Accepted'], ['draft', 'Draft'], ['declined', 'Declined'], ['invoiced', 'Invoiced']].map(([k, l]) => <button key={k} type="button" className={`chip ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l} {of(k).length}</button>)}
        </div>
        <label className="search" style={{ width: 'auto' }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search quotes…" aria-label="Search quotes" /></label>
        {rows.length === 0 && <Empty title={quotes.length ? 'Nothing here' : 'No quotes yet'}>{quotes.length ? 'Try another filter.' : 'Tap + to send your first quote.'}</Empty>}
        {rows.slice(0, 100).map((x) => (
          <section key={x.id} className="card pad">
            <button type="button" className="ph-row" style={{ padding: 0 }} onClick={() => go(`invoice/${x.id}`)}>
              <span className="t"><b>{x.customer?.name || '—'}</b><span>{x.number} · {x.reference || (x.lines || [])[0]?.name || ''}</span></span>
              <span className="ph-amt"><Money value={x.total} currency={x.currency} /><small><Pill status={tone(x)}>{label(x)}</Pill></small></span>
            </button>
            {(['sent', 'expired', 'accepted', 'draft'].includes(x.status)) && <div className="btnrow">
              {x.status === 'accepted' && <button type="button" className="btn pri" onClick={() => go(`invoice/new?from=${x.id}`)}><Icon name="arrow" size={16} />Make invoice</button>}
              {['sent', 'expired'].includes(x.status) && <>
                <button type="button" className="btn" onClick={() => mark(x, 'accepted')}><Icon name="check" size={16} />Said yes</button>
                <button type="button" className="btn" onClick={() => followUp(x)}><Icon name="send" size={16} />Follow up</button>
                <button type="button" className="iconbtn" aria-label={`${x.number}: customer said no`} onClick={() => mark(x, 'declined')}><Icon name="x" size={18} /></button>
              </>}
              {x.status === 'draft' && <button type="button" className="btn" onClick={() => go(`invoice/${x.id}`)}><Icon name="pencil" size={16} />Finish and send</button>}
            </div>}
          </section>
        ))}
      </>
    );
  }
  return (
    <>
      <PageBar title="Quotes" meta={<>{open.length} open · worth <Money value={sum(open)} /></>}>
        <button type="button" className="btn pri" onClick={() => go('invoice/new?type=quote')}><Icon name="plus" />New quote</button>
      </PageBar>
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 12 }} aria-label="Where your quotes are">
        {STAGES.map(([k, l, sub]) => {
          const list = of(k);
          const extra = k === 'sent' ? (endingSoon.length ? `${endingSoon.length} end this week` : 'None ending soon') : k === 'invoiced' ? (rate.pct !== null ? `${rate.pct}% of quotes won` : 'No decisions yet') : k === 'declined' ? 'Declined or expired' : sub;
          return (
            <button key={k} type="button" className={`stage ${tab === k ? 'on' : ''}`} onClick={() => setTab(tab === k ? '' : k)} aria-pressed={tab === k}>
              <span className="muted small" style={{ fontWeight: 600 }}>{l}</span><span className="n">{list.length}</span><span className="small"><b><Money value={sum(list)} /></b></span><span className="muted small">{extra}</span>
            </button>
          );
        })}
      </section>
      {endingSoon[0] && <div className="notice warn"><Icon name="calendar" /><span><b>{endingSoon[0].number} for {endingSoon[0].customer?.name} {daysBetween(today, endingSoon[0].validUntil) <= 0 ? 'ends today' : `ends in ${daysBetween(today, endingSoon[0].validUntil)} days`}.</b> Follow up, or move its end date.</span>
        <span className="spacer" /><button type="button" className="btn sm" onClick={() => followUp(endingSoon[0])}><Icon name="send" size={14} />Follow up</button></div>}
      <section className="card">
        <div className="card-head">
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={!tab} className={`tab ${!tab ? 'on' : ''}`} onClick={() => setTab('')}>All ({quotes.length})</button>
            {[['sent', 'Waiting'], ['accepted', 'Accepted'], ['declined', 'Declined'], ['invoiced', 'Invoiced'], ['draft', 'Draft']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l} ({of(k).length})</button>)}
          </div>
          <label className="search" style={{ flex: '1 1 220px', width: 'auto' }}><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search client, job or quote number…" aria-label="Search quotes" /></label>
          <div style={{ width: 150 }}><Select value={year} onChange={setYear} aria-label="Year" options={[['', 'All Years'], ...fys.map((f) => [f.key, f.label])]} /></div>
        </div>
        {rows.length === 0 ? <Empty title={quotes.length ? 'Nothing here' : 'No quotes yet'} action={!quotes.length && <button type="button" className="btn pri" onClick={() => go('invoice/new?type=quote')}><Icon name="plus" />New quote</button>}>{quotes.length ? 'Try another tab.' : 'Send a quote, then turn it into an invoice with one click when the customer says yes.'}</Empty> : (
          <div className="table-wrap"><table className="list">
            <thead><tr><th>Quote</th><th>Client · job</th><th>Sent</th><th>Valid until</th><th className="num">Value</th><th>Status</th><th /></tr></thead>
            <tbody>{rows.map((x) => (
              <tr key={x.id} className="click" onClick={() => go(`invoice/${x.id}`)}>
                <td><b style={{ color: 'var(--ink)' }}>{x.number}</b></td>
                <td><b style={{ color: 'var(--ink)' }}>{x.customer?.name || '—'}</b><div className="muted small">{x.reference || (x.lines || [])[0]?.name || ''}</div></td>
                <td>{x.draft ? '—' : shortDate(x.date)}</td><td>{shortDate(x.validUntil)}</td>
                <td className="num"><b><Money value={x.total} currency={x.currency} /></b></td>
                <td><Pill status={tone(x)}>{label(x)}</Pill>{x.followedUp && x.status === 'sent' && <div className="muted small">Followed up {shortDate(x.followedUp)}</div>}</td>
                <td onClick={(e) => e.stopPropagation()}><div className="actions" style={{ gap: 6 }}>
                  {x.status === 'accepted' && <button type="button" className="btn sm pri" onClick={() => go(`invoice/new?from=${x.id}`)}><Icon name="arrow" size={14} />Make invoice</button>}
                  {['sent', 'expired'].includes(x.status) && <>
                    <button type="button" className="btn sm" onClick={() => mark(x, 'accepted')}><Icon name="check" size={14} />Customer said yes</button>
                    <button type="button" className="btn sm" onClick={() => followUp(x)}><Icon name="send" size={14} />Follow up</button>
                    <button type="button" className="iconbtn" title="Customer said no" aria-label={`${x.number}: customer said no`} onClick={() => mark(x, 'declined')}><Icon name="x" size={16} /></button>
                  </>}
                  {x.status === 'draft' && <button type="button" className="btn sm" onClick={() => go(`invoice/${x.id}`)}><Icon name="pencil" size={14} />Finish and send</button>}
                  {x.status === 'invoiced' && x.convertedTo && <button type="button" className="btn sm" onClick={() => go(`invoice/${x.convertedTo}`)}>Open {x.convertedNumber}</button>}
                </div></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <div className="muted small" style={{ padding: '12px 18px', borderTop: '1px solid #eef1f5' }}><b>Customer said yes</b> marks a quote accepted; <b>Make invoice</b> copies everything onto a new invoice and keeps the link.</div>
      </section>
    </>
  );
}
