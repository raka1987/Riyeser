// 2.8.0 One payslip design for every place a payslip goes: the screen, printing, "Save PDF" (desktop) and email.
// Plain HTML with inline styles only (email programs drop <style> blocks and classes), in tables (email-safe layout).
// Used by the browser (window.RPayslip, staff.js) and the server (mailer.js: require of this same file).
//
// html(p, o): p = a payslip (payslips row, or a pay run line, with ytd); o = {
//   brand: { name, legal_name, tax_line, address_lines[], contact_lines[], logo: { uri } }, labels: { fund, tax_long,
//   tax_no_short, country }, money: n => '$1.00', run: { pay_date, period_start, period_end, extra_reason }, accent }
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.RPayslip = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const J = v => { try { return typeof v === 'string' ? JSON.parse(v || '[]') : (v || []); } catch { return []; } };
  const n2 = n => (+n || 0).toFixed(2);
  const longDate = d => { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) return String(d || ''); return new Date(d + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };
  // only the last few characters of a tax or bank number on a payslip (it may be printed, emailed or left on a desk)
  const mask = (v, keep = 3) => { const s = String(v || '').replace(/\s+/g, ''); if (!s) return ''; return s.length <= keep ? s : '•••' + s.slice(-keep); };
  const LEAVE = { annual: 'Annual leave', sick: 'Sick leave', other: 'Other paid leave', payout: 'Unused annual leave paid out' };
  const INK = '#0f1d3d', TEXT = '#2c3a5a', MUTED = '#5b6780', LINE = '#e2e6ec', SOFT = '#f4f6f9';

  function html(p, o = {}) {
    const run = o.run || p, L = o.labels || {}, money = o.money || (n => '$' + n2(n)), b = o.brand || {}, A = o.accent || '#1e3a8a';
    const fund = L.fund || 'Retirement fund', taxLong = L.tax_long || 'Income tax', taxNo = L.tax_no_short || 'Tax no.';
    const hourly = p.pay_type === 'hourly', rate = +p.pay_rate || 0, lines = J(p.pay_lines), leave = J(p.leave_lines), ded = J(p.deduction_lines);
    const draft = p.status === 'draft';
    const td = (x, s = '') => `<td style="padding:7px 10px;border-bottom:1px solid ${LINE};color:${TEXT};${s}">${x}</td>`;
    const tdr = (x, s = '') => td(x, `text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;${s}`);
    const head = cols => `<tr>${cols.map(([t, r]) => `<th style="padding:6px 10px;text-align:${r ? 'right' : 'left'};font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:${MUTED};font-weight:600;border-bottom:1.5px solid ${LINE}">${t}</th>`).join('')}</tr>`;
    const section = (title, body) => `<div style="margin:18px 0 0"><div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:${A};font-weight:700;margin:0 0 6px">${title}</div>${body}</div>`;
    const table = rows => `<table role="presentation" style="width:100%;border-collapse:collapse;font-size:13.5px">${rows}</table>`;
    const total = (label, amount, strong = false) => `<tr><td colspan="3" style="padding:9px 10px;font-weight:700;color:${INK}">${label}</td><td style="padding:9px 10px;text-align:right;font-weight:700;color:${INK};white-space:nowrap;font-variant-numeric:tabular-nums${strong ? ';font-size:15px' : ''}">${amount}</td></tr>`;

    // ---- earnings: description, hours, rate, amount
    const earn = [];
    if (hourly) {
      const ord = p.ordinary_hours ?? (lines.length ? Math.round((+p.base_pay / (rate || 1)) * 100) / 100 : +p.hours);
      if (+ord || !lines.length) earn.push([lines.length ? 'Ordinary hours' : 'Hours worked', n2(ord), money(rate), money(p.base_pay)]);
      for (const x of lines) earn.push([esc(String(x.label).replace(/\s*×\s*[\d.]+$/, '')), n2(x.hours), `${money(rate * x.rate)} <span style="color:${MUTED}">(×${x.rate})</span>`, money(x.amount)]);
    } else earn.push(['Salary', '', '', money(p.base_pay)]);
    for (const x of leave) earn.push([`${LEAVE[x.kind] || 'Leave'} <span style="color:${MUTED}">(${x.days} day${x.days === 1 ? '' : 's'}${x.late ? ', earlier dates' : ''})</span>`, x.hours ? n2(x.hours) : '', hourly && x.hours ? money(rate) : '', x.amount ? money(x.amount) : 'in salary']);
    if (+p.allowances) earn.push(['Allowances', '', '', money(p.allowances)]);
    const earnTable = table(head([['Description'], ['Hours', 1], ['Rate', 1], ['Amount', 1]]) + earn.map(r => `<tr>${td(r[0])}${tdr(r[1])}${tdr(r[2])}${tdr(r[3])}</tr>`).join('') + total('Gross pay', money(p.gross)));

    // ---- deductions
    const dl = [[taxLong, +p.paye]];
    if (+p.fnpf_employee) dl.push([`${fund} (your contribution)`, +p.fnpf_employee]);
    if (ded.length) for (const d of ded) dl.push([esc(d.name), +d.amount]); else if (+p.other_deductions) dl.push(['Other deductions', +p.other_deductions]);
    const dTotal = dl.reduce((a, d) => a + d[1], 0);
    const dedTable = table(head([['Description'], ['', 1], ['', 1], ['Amount', 1]]) + dl.map(d => `<tr>${td(d[0])}${td('')}${td('')}${tdr(money(d[1]))}</tr>`).join('') + total('Total deductions', money(dTotal)));

    // ---- summary tiles
    const tile = (k, v, on) => `<td style="width:33.3%;padding:0 ${on ? '0' : '8px'} 0 0;vertical-align:top"><div style="border:1px solid ${on ? A : LINE};background:${on ? A : '#fff'};border-radius:10px;padding:12px 14px">
      <div style="font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:${on ? 'rgba(255,255,255,.8)' : MUTED};font-weight:600">${k}</div>
      <div style="font-size:${on ? 22 : 18}px;font-weight:700;color:${on ? '#fff' : INK};margin-top:3px;font-variant-numeric:tabular-nums">${v}</div></div></td>`;
    const tiles = `<table role="presentation" style="width:100%;border-collapse:collapse;margin:16px 0 0"><tr>${tile('Gross pay', money(p.gross))}${tile('Deductions', money(dTotal))}${tile('Net pay', money(p.net), true)}</tr></table>`;

    // ---- employer contributions (on top of pay, not taken from it)
    const er = +p.fnpf_employer ? section(`Paid by ${esc(b.name || 'your employer')} on top of your pay`, table(`<tr>${td(`${esc(fund)}${p.fnpf_no ? ` <span style="color:${MUTED}">· ${esc(p.fnpf_no)}</span>` : ''}`)}${tdr(money(p.fnpf_employer))}</tr>`)) : '';

    // ---- year to date and leave
    const Y = p.ytd;
    const kv = pairs => `<table role="presentation" style="width:100%;border-collapse:collapse;font-size:13px">${pairs.reduce((rows, x, i) => (i % 2 ? rows[rows.length - 1].push(x) : rows.push([x]), rows), [])
      .map(r => `<tr>${r.map(([k, v]) => `<td style="padding:5px 10px;border-bottom:1px solid ${LINE};color:${MUTED};width:25%">${k}</td><td style="padding:5px 10px;border-bottom:1px solid ${LINE};text-align:right;color:${INK};width:25%;font-variant-numeric:tabular-nums">${v}</td>`).join('')}${r.length < 2 ? '<td></td><td></td>' : ''}</tr>`).join('')}</table>`;
    const ytd = Y ? section(`Year to date · ${esc(Y.year)}`, kv([['Gross pay', money(Y.gross)], [esc(taxLong), money(Y.paye)], ['Net pay', money(Y.net)], ['Paid hours', n2(Y.hours)],
      [`${esc(fund)} (employer)`, money(Y.fnpf_employer)], ...(+Y.fnpf_employee ? [[`${esc(fund)} (yours)`, money(Y.fnpf_employee)]] : []), ...(+Y.deductions ? [['Other deductions', money(Y.deductions)]] : [])])) : '';
    const lvBal = Y ? section('Leave balances', kv([['Annual leave left', `${Y.annual_left} days`], ['Sick leave left', `${Y.sick_left} days`], ['Annual leave taken', `${Y.annual_taken} days`], ['Sick leave taken', `${Y.sick_taken} days`],
      ...(Y.other_taken ? [['Other paid leave taken', `${Y.other_taken} days`]] : []), ...(Y.unpaid_taken ? [['Unpaid leave taken', `${Y.unpaid_taken} days`]] : [])])) : '';

    // ---- header and employee
    const small = [b.legal_name, b.tax_line, ...(b.address_lines || []), (b.contact_lines || []).join(' · ')].filter(Boolean);
    const header = `<table role="presentation" style="width:100%;border-collapse:collapse"><tr>
      <td style="vertical-align:top">${b.logo && b.logo.uri ? `<img src="${b.logo.uri}" alt="" style="display:block;max-width:180px;max-height:56px;width:auto;height:auto;margin:0 0 8px">` : ''}
        <div style="font-size:17px;font-weight:700;color:${INK}">${esc(b.name || '')}</div>${small.map(x => `<div style="font-size:12px;color:${MUTED};line-height:1.45">${esc(x)}</div>`).join('')}</td>
      <td style="vertical-align:top;text-align:right;white-space:nowrap"><div style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:${A};font-weight:700">Payslip${draft ? ' · draft' : ''}</div>
        <div style="font-size:20px;font-weight:700;color:${INK};margin-top:2px">${run.pay_date ? 'Paid ' + esc(longDate(run.pay_date)) : 'Not paid yet'}</div>
        ${run.extra_reason ? `<div style="font-size:12px;color:${MUTED}">Extra pay: ${esc(run.extra_reason)}</div>` : ''}</td></tr></table>`;
    const who = `<table role="presentation" style="width:100%;border-collapse:collapse;margin:16px 0 0;background:${SOFT};border-radius:10px"><tr>
      <td style="padding:12px 14px;vertical-align:top"><div style="font-size:16px;font-weight:700;color:${INK}">${esc(p.employee_name)}</div><div style="font-size:12.5px;color:${MUTED}">${esc([p.position, p.employee_no].filter(Boolean).join(' · '))}</div></td>
      <td style="padding:12px 14px;vertical-align:top;font-size:12.5px;color:${TEXT}"><div style="color:${MUTED}">Pay period</div><div style="font-weight:600">${esc(longDate(run.period_start || p.period_start))} – ${esc(longDate(run.period_end || p.period_end))}</div></td>
      <td style="padding:12px 14px;vertical-align:top;font-size:12.5px;color:${TEXT}"><div style="color:${MUTED}">${esc(hourly ? 'Pay rate' : 'Salary')}</div><div style="font-weight:600">${hourly ? money(rate) + ' an hour' : money(rate) + ' a year'}</div></td>
      <td style="padding:12px 14px;vertical-align:top;font-size:12.5px;color:${TEXT}"><div style="color:${MUTED}">${esc(taxNo)}</div><div style="font-weight:600">${esc(mask(p.tin) || '—')}</div></td></tr></table>`;
    const breaks = hourly && +p.break_hours ? `<div style="font-size:12px;color:${MUTED};margin:6px 0 0">Hours worked ${n2(p.worked_hours)}, less unpaid breaks ${n2(p.break_hours)}.</div>` : '';
    const adjusted = /Hours adjusted /.test(p.notes || '') ? `<div style="font-size:12px;color:#8a5a00;margin:6px 0 0">${esc((p.notes.match(/Hours adjusted [^·]*/) || [''])[0].trim())}</div>` : '';
    const bank = p.bank_account ? ` to the account ending ${esc(mask(p.bank_account, 4).replace('•••', ''))}` : '';
    return `<div class="payslip" style="max-width:720px;margin:0 auto 28px;font-family:'Segoe UI',Inter,Arial,sans-serif;color:${TEXT};background:#fff;border:1px solid ${LINE};border-radius:14px;padding:22px 24px;box-sizing:border-box;page-break-after:always;break-after:page">
      ${draft ? `<div style="background:#fdecea;color:#b42318;border-radius:8px;padding:7px 10px;font-size:12.5px;font-weight:700;margin:0 0 12px">DRAFT: not from a finalised pay run${p.part ? ' · part of a pay period (in proportion)' : ''}</div>` : ''}
      ${header}${who}${tiles}
      ${section('Earnings', earnTable + breaks + adjusted)}
      ${section('Deductions', dedTable)}
      <table role="presentation" style="width:100%;border-collapse:collapse;margin:14px 0 0;border-top:2px solid ${INK}"><tr><td style="padding:10px 10px 0;font-size:15px;font-weight:700;color:${INK}">Net pay${bank ? `<div style="font-size:12px;font-weight:400;color:${MUTED}">Paid${bank}</div>` : ''}</td><td style="padding:10px 10px 0;text-align:right;font-size:22px;font-weight:700;color:${INK};white-space:nowrap">${money(p.net)}</td></tr></table>
      ${er}${ytd}${lvBal}
      <div style="font-size:11px;color:${MUTED};margin:18px 0 0;text-align:center">Keep this payslip for your records.</div></div>`;
  }
  return { html, mask, longDate };
}));
