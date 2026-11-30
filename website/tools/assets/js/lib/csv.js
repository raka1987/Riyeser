// RFC 4180 CSV parse/serialise with spreadsheet formula-injection protection.

/** Cells that a spreadsheet would treat as a formula (OWASP CSV injection guidance). */
const DANGEROUS = /^[=+\-@\t\r]/;

/** Neutralise a text cell so spreadsheet apps show it as text, not a formula. */
export function neutralise(value) {
  const s = value == null ? '' : String(value);
  return DANGEROUS.test(s) ? `'${s}` : s;
}

/** Is this a plain number that is safe to leave as-is (e.g. -12.5)? */
export const isPlainNumber = (s) => /^-?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i.test(String(s).trim());

function quote(s, delimiter) {
  return /["\r\n]/.test(s) || s.includes(delimiter) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * @param {any[][]} rows
 * @param {{delimiter?:string, protect?:boolean, bom?:boolean, eol?:string}} opts
 *  protect: neutralise formula-like text (numbers are left alone). Defaults to true.
 */
export function toCsv(rows, { delimiter = ',', protect = true, bom = true, eol = '\r\n' } = {}) {
  const body = rows.map((r) => r.map((v) => {
    let s = v == null ? '' : String(v);
    if (protect && !(typeof v === 'number' || isPlainNumber(s))) s = neutralise(s);
    return quote(s, delimiter);
  }).join(delimiter)).join(eol);
  return (bom ? '﻿' : '') + body + (rows.length ? eol : '');
}

export class CsvError extends Error {}

export function detectDelimiter(text) {
  const sample = text.slice(0, 5000).split(/\r?\n/).slice(0, 10);
  let best = ',', bestScore = -1;
  for (const d of [',', ';', '\t', '|']) {
    const counts = sample.map((l) => l.split(d).length - 1).filter((n) => n > 0);
    if (!counts.length) continue;
    const consistent = counts.filter((c) => c === counts[0]).length;
    const score = consistent * 10 + counts[0];
    if (score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}

export function parseCsv(text, { delimiter } = {}) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const d = delimiter || detectDelimiter(text);
  const rows = []; let row = []; let field = ''; let q = false; let i = 0; let fieldStarted = false;
  while (i < text.length) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        q = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"' && !fieldStarted) { q = true; fieldStarted = true; i++; continue; }
    if (c === d) { row.push(field); field = ''; fieldStarted = false; i++; continue; }
    if (c === '\r' || c === '\n') {
      row.push(field); rows.push(row); row = []; field = ''; fieldStarted = false;
      i += c === '\r' && text[i + 1] === '\n' ? 2 : 1; continue;
    }
    field += c; fieldStarted = true; i++;
  }
  if (q) throw new CsvError('CSV has an unclosed quote — the file may be truncated.');
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return { rows, delimiter: d };
}
