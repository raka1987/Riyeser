// Web Worker for spreadsheet/data conversions. Input bytes are never modified.
import { openWorkbook, readSheet, writeXlsx } from './lib/xlsx.js';
import { parseCsv, toCsv } from './lib/csv.js';

const dec = new TextDecoder('utf-8');

function jsonToRows(text) {
  let data;
  try { data = JSON.parse(text.replace(/^﻿/, '')); } catch (e) { throw new Error('JSON could not be parsed: ' + e.message); }
  if (!Array.isArray(data)) {
    const arr = Object.values(data).find(Array.isArray);
    if (!arr) throw new Error('JSON must be an array of objects (or contain one).');
    data = arr;
  }
  if (data.every(Array.isArray)) return data.map((r) => r.map(cell));
  const keys = [];
  for (const o of data) if (o && typeof o === 'object') for (const k of Object.keys(o)) if (!keys.includes(k)) keys.push(k);
  if (!keys.length) return [['value'], ...data.map((v) => [cell(v)])];
  return [keys, ...data.map((o) => keys.map((k) => cell(o?.[k])))];
}
const cell = (v) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : v);
function rowsToJson(rows) {
  const [head = [], ...body] = rows;
  const keys = head.map((h, i) => String(h || `column${i + 1}`));
  return JSON.stringify(body.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? '']))), null, 2);
}

self.onmessage = async (e) => {
  const { id, op, kind, to, bytes, sheet = 0, protect = true } = e.data;
  try {
    if (op === 'sheets') {
      const wb = await openWorkbook(bytes);
      self.postMessage({ id, ok: true, sheets: wb.sheets.map((s) => ({ name: s.name, hidden: s.hidden })) });
      return;
    }
    let rows; const warnings = [];
    if (kind === 'xlsx') { const wb = await openWorkbook(bytes); const r = await readSheet(wb, sheet); rows = r.rows; warnings.push(...r.warnings); }
    else if (kind === 'csv' || kind === 'tsv') rows = parseCsv(dec.decode(bytes), kind === 'tsv' ? { delimiter: '\t' } : {}).rows;
    else if (kind === 'json') rows = jsonToRows(dec.decode(bytes));
    else throw new Error('Unsupported input.');
    if (!rows.length) throw new Error('The file has no data rows.');
    let out, mime;
    if (to === 'csv') { out = new TextEncoder().encode(toCsv(rows, { protect })); mime = 'text/csv;charset=utf-8'; if (protect) warnings.push('Text starting with = + - @ is prefixed with an apostrophe so spreadsheet apps cannot run it as a formula.'); }
    else if (to === 'json') { out = new TextEncoder().encode(rowsToJson(rows)); mime = 'application/json'; }
    else if (to === 'xlsx') { out = await writeXlsx(rows); mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'; warnings.push('Numbers are stored as numbers; values with leading zeros (like phone numbers) stay as text.'); }
    else throw new Error('Unsupported output.');
    self.postMessage({ id, ok: true, out, mime, rows: rows.length, warnings }, [out.buffer]);
  } catch (err) {
    self.postMessage({ id, ok: false, error: err.message || String(err) });
  }
};
