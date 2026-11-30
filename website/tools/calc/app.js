import { mountShell, toolHeader, $, $$, copyText, fieldError, toast } from '../assets/js/shell.js';
import * as D from '../assets/js/lib/decimal.js';
import { esc } from '../assets/js/lib/sanitize.js';

mountShell({ tool: 'calc' });
$('#head').innerHTML = toolHeader('calc', [
  { i: 'bolt', b: 'Free to use', s: 'No account required' },
  { i: 'device', b: 'Private', s: 'Nothing leaves your device' },
  { i: 'check', b: 'Exact maths', s: 'Decimal, not floating point' },
]);

let RATES = { rates: [], reviewed: '' };
try { RATES = await (await fetch('../assets/data/tax-rates.json')).json(); }
catch { toast('Country suggestions could not be loaded. You can still enter your own tax rate.', { type: 'error' }); }

const money = (v) => D.format(v, 2);
const pctFmt = (v) => (v == null ? '—' : D.format(v, 2) + '%');

const CALCS = [
  {
    id: 'tax', cat: 'Tax', name: 'Sales tax / VAT / GST', desc: 'Add tax to a price, or work out the tax inside a tax-inclusive price. Works with any country — enter your own rate or pick a country for a suggestion.',
    fields: [
      { k: 'amount', label: 'Amount', ph: '0.00', inputmode: 'decimal' },
      { k: 'rate', label: 'Tax rate', type: 'rate' },
      { k: 'mode', label: 'Calculation', type: 'seg', options: [['add', 'Add tax'], ['remove', 'Remove tax']] },
    ],
    run(v) {
      const r = v.rate;
      const res = v.mode === 'remove' ? D.taxRemove(v.amount, r) : D.taxAdd(v.amount, r);
      return {
        rows: [['Amount excluding tax', money(res.net)], [`Tax (${r}%)`, money(res.tax)], ['Amount including tax', money(res.gross)]],
        headline: v.mode === 'remove' ? ['Tax included', money(res.tax)] : ['Total incl. tax', money(res.gross)],
      };
    },
    formula: (v) => v.mode === 'remove'
      ? `Remove tax: net = gross ÷ (1 + rate). Tax = gross − net. Example: 110.00 ÷ 1.10 = 100.00, tax 10.00.`
      : `Add tax: tax = net × rate. Gross = net + tax. Example: 100.00 × 10% = 10.00, gross 110.00.`,
  },
  {
    id: 'margin', cat: 'Pricing', name: 'Margin & markup', desc: 'Compare cost and selling price to see profit, margin and markup.',
    fields: [{ k: 'cost', label: 'Cost price', inputmode: 'decimal' }, { k: 'price', label: 'Selling price', inputmode: 'decimal' }],
    run(v) {
      const r = D.marginMarkup(v.cost, v.price);
      return { rows: [['Profit', money(r.profit)], ['Gross margin', pctFmt(r.margin)], ['Markup', pctFmt(r.markup)]], headline: ['Margin', pctFmt(r.margin)],
        notes: [r.margin == null && 'Margin is undefined when the selling price is zero.', r.markup == null && 'Markup is undefined when the cost is zero.', r.profit < 0n && 'You are selling below cost.'].filter(Boolean) };
    },
    formula: () => 'Profit = price − cost. Margin = profit ÷ selling price. Markup = profit ÷ cost. Example: cost 60, price 100 → margin 40%, markup 66.67%.',
  },
  {
    id: 'price', cat: 'Pricing', name: 'Price from margin or markup', desc: 'Find the selling price that gives a target margin or markup.',
    fields: [{ k: 'cost', label: 'Cost price', inputmode: 'decimal' }, { k: 'target', label: 'Target %', inputmode: 'decimal' },
      { k: 'basis', label: 'Target is a', type: 'seg', options: [['margin', 'Margin'], ['markup', 'Markup']] }],
    run(v) {
      const price = v.basis === 'markup' ? D.priceForMarkup(v.cost, v.target) : D.priceForMargin(v.cost, v.target);
      const profit = price - D.round(D.parse(v.cost));
      return { rows: [['Selling price (excl. tax)', money(price)], ['Profit per unit', money(profit)]], headline: ['Selling price', money(price)] };
    },
    formula: (v) => v.basis === 'markup' ? 'Price = cost × (1 + markup). Example: cost 60, markup 50% → 90.00.' : 'Price = cost ÷ (1 − margin). Example: cost 60, margin 40% → 100.00.',
  },
  {
    id: 'discount', cat: 'Pricing', name: 'Discount', desc: 'Work out the sale price and saving for a percentage discount.',
    fields: [{ k: 'price', label: 'Original price', inputmode: 'decimal' }, { k: 'off', label: 'Discount %', inputmode: 'decimal' }],
    run(v) { const r = D.discount(v.price, v.off); return { rows: [['You save', money(r.saving)], ['Sale price', money(r.final)]], headline: ['Sale price', money(r.final)] }; },
    formula: () => 'Saving = price × discount. Sale price = price − saving. Example: 80.00 at 25% off → save 20.00, pay 60.00.',
  },
  {
    id: 'percent', cat: 'General', name: 'Percentage change', desc: 'Percentage increase or decrease between two values.',
    fields: [{ k: 'from', label: 'From', inputmode: 'decimal' }, { k: 'to', label: 'To', inputmode: 'decimal' }],
    run(v) { const r = D.percentChange(v.from, v.to); return { rows: [['Change', D.format(D.parse(v.to) - D.parse(v.from), 2)], ['Percentage change', pctFmt(r)]], headline: [r < 0n ? 'Decrease' : 'Increase', pctFmt(r)] }; },
    formula: () => '% change = (new − old) ÷ |old| × 100. Example: 80 → 100 is +25%.',
  },
  {
    id: 'loan', cat: 'Finance', name: 'Loan repayment estimate', desc: 'Estimate regular repayments for an amortising loan.',
    fields: [{ k: 'principal', label: 'Loan amount', inputmode: 'decimal' }, { k: 'rate', label: 'Interest rate (% per year)', inputmode: 'decimal' },
      { k: 'years', label: 'Term (years)', inputmode: 'decimal' },
      { k: 'freq', label: 'Repayments', type: 'seg', options: [['12', 'Monthly'], ['26', 'Fortnightly'], ['52', 'Weekly']] }],
    run(v) {
      const r = D.loan(v.principal, v.rate, v.years, Number(v.freq));
      const per = { 12: 'month', 26: 'fortnight', 52: 'week' }[v.freq];
      return { rows: [[`Repayment per ${per}`, money(r.payment)], ['Number of repayments', String(r.periods)], ['Total repaid', money(r.total)], ['Total interest', money(r.interest)]],
        headline: [`Per ${per}`, money(r.payment)],
        notes: ['Assumes a fixed rate for the whole term, interest compounded each repayment period, equal repayments in arrears, and no fees or charges. Lenders calculate differently — ask your lender for an exact figure. Totals use the rounded repayment, so the final repayment may differ slightly.'] };
    },
    formula: () => 'Repayment = P × r × (1 + r)ⁿ ÷ ((1 + r)ⁿ − 1), where r = annual rate ÷ repayments per year and n = years × repayments per year.',
  },
];

const state = { id: 'tax', values: {}, last: null };

// Directory grouped by category
function renderDir() {
  const cats = [...new Set(CALCS.map((c) => c.cat))];
  $('#dir').innerHTML = cats.map((cat) => `<h3 class="small muted" style="margin:12px 4px 6px;text-transform:uppercase;letter-spacing:.04em">${cat}</h3>` +
    CALCS.filter((c) => c.cat === cat).map((c) => `<a class="side-link" href="#${c.id}" ${c.id === state.id ? 'aria-current="page"' : ''}><span><b>${esc(c.name)}</b></span></a>`).join('')).join('');
}

function rateOptions(selected) {
  return RATES.rates.map((r) => `<option value="${r.code}" ${selected === r.code ? 'selected' : ''}>${esc(r.country)} — ${r.rate ? `${esc(r.tax)} ${r.rate}%` : 'enter your local rate'}</option>`).join('');
}
// Remember the user's own choice on this device only (never sent anywhere).
const PREF = 'rft.calc.tax';
function loadPref() { try { return JSON.parse(localStorage.getItem(PREF) || '{}'); } catch { return {}; } }
function savePref(v) { try { localStorage.setItem(PREF, JSON.stringify({ rate: v.rate, country: v.country })); } catch { /* ignore */ } }

function renderForm() {
  const c = CALCS.find((x) => x.id === state.id);
  $('#calc-title').textContent = c.name;
  $('#calc-desc').textContent = c.desc;
  const v = state.values[c.id] ||= (c.id === 'tax' ? loadPref() : {});
  const form = $('#calc-form');
  form.innerHTML = c.fields.map((f) => {
    const id = `in-${f.k}`;
    if (f.type === 'seg') {
      v[f.k] ||= f.options[0][0];
      return `<div class="field"><span class="label" id="${id}-l">${f.label}</span><div class="seg" role="group" aria-labelledby="${id}-l">${f.options.map(([val, l]) =>
        `<button type="button" data-k="${f.k}" data-v="${val}" aria-pressed="${v[f.k] === val}">${l}</button>`).join('')}</div></div>`;
    }
    if (f.type === 'rate') {
      const sel = RATES.rates.find((r) => r.code === v.country);
      return `<div class="field"><label for="in-rate">Tax rate (%)</label>
        <input id="in-rate" data-k="rate" inputmode="decimal" value="${esc(v.rate ?? '')}" placeholder="e.g. 10" autocomplete="off" aria-describedby="rate-hint">
        <div class="hint" id="rate-hint">Enter the rate that applies to you. Not sure? Pick your country below for a suggestion.</div></div>
        <div class="field"><label for="in-country">Suggest a rate for <span class="muted">(optional)</span></label>
        <select id="in-country" data-k="country"><option value="">Choose a country…</option>${rateOptions(v.country)}</select>
        <div class="hint" id="country-hint">${sel ? `${esc(sel.country)}: ${sel.rate ? `standard ${esc(sel.tax)} ${esc(sel.rate)}%` : esc(sel.tax)}${sel.note ? ` — ${esc(sel.note.replace(/\.$/, ''))}` : ''}. Suggestion only (last reviewed ${esc(RATES.reviewed)}); reduced, zero and local rates are not included. Check with your local tax authority.` : ''}</div></div>`;
    }
    return `<div class="field"><label for="${id}">${f.label}</label><input id="${id}" data-k="${f.k}" type="text" inputmode="${f.inputmode || 'decimal'}" value="${esc(v[f.k] || '')}" placeholder="${f.ph || ''}" autocomplete="off"></div>`;
  }).join('') + `<button class="btn primary" type="submit">Calculate</button> <button class="btn ghost" type="reset">Clear</button>`;
  $('#formula').textContent = c.formula(v);
  renderDir();
}

const form = $('#calc-form');
form.addEventListener('input', (e) => {
  const k = e.target.dataset.k; if (!k) return;
  state.values[state.id][k] = e.target.value;
  fieldError(e.target, null);
});
form.addEventListener('change', (e) => {
  if (e.target.dataset.k === 'country') {
    const v = state.values[state.id]; v.country = e.target.value;
    const sel = RATES.rates.find((r) => r.code === v.country);
    if (sel?.rate) v.rate = sel.rate;
    renderForm(); $(sel?.rate ? '#in-country' : '#in-rate').focus();
  }
});
form.addEventListener('click', (e) => {
  const b = e.target.closest('.seg button'); if (!b) return;
  state.values[state.id][b.dataset.k] = b.dataset.v;
  $$(`.seg button[data-k="${b.dataset.k}"]`, form).forEach((x) => x.setAttribute('aria-pressed', x === b));
  $('#formula').textContent = CALCS.find((x) => x.id === state.id).formula(state.values[state.id]);
  if (state.last) calculate();
});
form.addEventListener('reset', (e) => { e.preventDefault(); state.values[state.id] = {}; state.last = null; renderForm(); clearResult(); });
form.addEventListener('submit', (e) => { e.preventDefault(); calculate(); });

function clearResult() {
  $('#result').innerHTML = '<div class="empty"><p>Enter values and press Calculate.</p></div>';
  $('#copy').disabled = $('#print').disabled = true;
}

function calculate() {
  const c = CALCS.find((x) => x.id === state.id);
  const v = { ...state.values[c.id] };
  // Validate every numeric field first so all errors show at once.
  let bad = false;
  for (const f of c.fields) {
    if (f.type === 'seg') continue;
    if (f.type === 'rate') {
      const inp = $('#in-rate');
      try { const r = D.parse(v.rate); if (r < 0n || r > D.fromInt(100)) throw new D.DecimalError('Rate must be between 0 and 100.'); v.rate = String(v.rate).trim(); fieldError(inp, null); }
      catch (err) { fieldError(inp, String(v.rate ?? '').trim() ? err.message : 'Enter a tax rate, or pick a country for a suggestion.'); bad = true; }
      continue;
    }
    const inp = $(`#in-${f.k}`);
    try { D.parse(v[f.k]); fieldError(inp, null); } catch (err) { fieldError(inp, err.message); bad = true; }
  }
  if (bad) { form.querySelector('[aria-invalid="true"]')?.focus(); return; }
  if (c.id === 'tax') savePref(v);
  try {
    const r = c.run(v);
    state.last = { calc: c.name, ...r };
    $('#result').innerHTML = `<div style="background:var(--blue-50);border-radius:12px;padding:16px;margin-bottom:12px">
        <div class="small muted">${esc(r.headline[0])}</div><div style="font-size:30px;font-weight:700;color:var(--navy)" data-testid="headline">${esc(r.headline[1])}</div></div>
      <table class="data"><tbody>${r.rows.map(([k, val]) => `<tr><th scope="row" style="position:static;background:none;font-weight:500">${esc(k)}</th><td style="text-align:right;font-variant-numeric:tabular-nums">${esc(val)}</td></tr>`).join('')}</tbody></table>
      ${(r.notes || []).map((n) => `<div class="alert info">${esc(n)}</div>`).join('')}`;
    $('#copy').disabled = $('#print').disabled = false;
  } catch (err) {
    $('#result').innerHTML = `<div class="alert error" role="alert">${esc(err.message)}</div>`;
    $('#copy').disabled = $('#print').disabled = true;
  }
}

$('#copy').addEventListener('click', () => {
  if (!state.last) return;
  copyText(`${state.last.calc}\n` + state.last.rows.map(([k, v]) => `${k}: ${v}`).join('\n'));
});
$('#print').addEventListener('click', () => window.print());

function route() {
  const id = location.hash.slice(1);
  state.id = CALCS.some((c) => c.id === id) ? id : 'tax';
  state.last = null;
  renderForm(); clearResult();
}
window.addEventListener('hashchange', route);
route();
