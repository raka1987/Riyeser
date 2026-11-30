// XLSX reader (values only) and minimal writer. No DOM — safe in Web Workers.
import { unzip, zip } from './zip.js';
import { parseXml, walk, child, kids, textOf, escapeXml } from './xml.js';

export class XlsxError extends Error {}
const dec = new TextDecoder();

function colToIndex(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) return null;
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { col: c - 1, row: parseInt(m[2], 10) - 1 };
}
export function indexToCol(i) {
  let s = ''; i++;
  while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
function isDateFormat(code) {
  if (!code) return false;
  const s = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  return /[dmyhs]/i.test(s) && !/^[#0.,%\s]*$/.test(s);
}
/** Excel serial date (1900 system) -> ISO string. */
export function serialToIso(serial, date1904 = false) {
  const ms = Math.round((serial - (date1904 ? -1462 : 0) - 25569) * 86400000);
  const d = new Date(ms);
  const iso = d.toISOString();
  return serial % 1 === 0 ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' ');
}

async function readText(entries, path) {
  const get = entries.get(path);
  return get ? dec.decode(await get()) : null;
}

/** List sheets and their XML paths. */
export async function openWorkbook(buf) {
  let entries;
  try { entries = unzip(buf); } catch (e) { throw new XlsxError(e.message); }
  const wbXml = await readText(entries, 'xl/workbook.xml');
  if (!wbXml) throw new XlsxError('This is not an Excel .xlsx workbook (xl/workbook.xml missing). Older .xls files are not supported — save as .xlsx first.');
  const wb = parseXml(wbXml);
  const relsXml = await readText(entries, 'xl/_rels/workbook.xml.rels');
  const rels = {};
  if (relsXml) for (const r of walk(parseXml(relsXml), 'Relationship')) rels[r.attrs.Id] = r.attrs.Target;
  const date1904 = [...walk(wb, 'workbookPr')].some((n) => n.attrs.date1904 === '1' || n.attrs.date1904 === 'true');
  const sheets = [...walk(wb, 'sheet')].map((s) => {
    const rid = s.attrs['r:id'] || Object.entries(s.attrs).find(([k]) => k.endsWith(':id'))?.[1];
    let target = rels[rid] || '';
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    return { name: s.attrs.name, path: target, hidden: s.attrs.state === 'hidden' || s.attrs.state === 'veryHidden' };
  });
  return { entries, sheets, date1904 };
}

/**
 * Read one sheet as a 2D array of display values.
 * @returns {{rows:string[][], formulas:number, warnings:string[]}}
 */
export async function readSheet(book, sheetIndex = 0, { maxCells = 5_000_000 } = {}) {
  const { entries, sheets, date1904 } = book;
  const sheet = sheets[sheetIndex];
  if (!sheet) throw new XlsxError('Sheet not found.');
  const sstXml = await readText(entries, 'xl/sharedStrings.xml');
  const sst = sstXml ? kids(parseXml(sstXml).children[0] || { children: [] }, 'si').map(textOf) : [];
  const stylesXml = await readText(entries, 'xl/styles.xml');
  const dateStyles = new Set();
  if (stylesXml) {
    const st = parseXml(stylesXml);
    const custom = {};
    for (const nf of walk(st, 'numFmt')) custom[nf.attrs.numFmtId] = nf.attrs.formatCode;
    const cellXfs = [...walk(st, 'cellXfs')][0];
    if (cellXfs) kids(cellXfs, 'xf').forEach((xf, i) => {
      const id = parseInt(xf.attrs.numFmtId || '0', 10);
      if (BUILTIN_DATE_FMTS.has(id) || isDateFormat(custom[id])) dateStyles.add(i);
    });
  }
  const xml = await readText(entries, sheet.path);
  if (!xml) throw new XlsxError(`Sheet "${sheet.name}" could not be read.`);
  const doc = parseXml(xml);
  const rows = []; let formulas = 0; let cells = 0; let width = 0;
  let nextRow = 0;
  for (const r of walk(doc, 'row')) {
    const rIdx = r.attrs.r ? parseInt(r.attrs.r, 10) - 1 : nextRow;
    nextRow = rIdx + 1;
    let nextCol = 0;
    for (const c of kids(r, 'c')) {
      if (++cells > maxCells) throw new XlsxError('This sheet is too large to convert in the browser.');
      const pos = c.attrs.r ? colToIndex(c.attrs.r) : { row: rIdx, col: nextCol };
      nextCol = pos.col + 1;
      const t = c.attrs.t || 'n';
      const v = child(c, 'v');
      if (child(c, 'f')) formulas++;
      let val = '';
      if (t === 's') val = v ? sst[parseInt(v.text, 10)] ?? '' : '';
      else if (t === 'inlineStr') { const is = child(c, 'is'); val = is ? textOf(is) : ''; }
      else if (t === 'b') val = v ? (v.text === '1' ? 'TRUE' : 'FALSE') : '';
      else if (t === 'e' || t === 'str') val = v ? v.text : '';
      else if (v && v.text !== '') {
        const num = Number(v.text);
        val = dateStyles.has(parseInt(c.attrs.s || '-1', 10)) && Number.isFinite(num) ? serialToIso(num, date1904) : v.text;
      }
      (rows[pos.row] ||= [])[pos.col] = val;
      width = Math.max(width, pos.col + 1);
    }
  }
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || [];
    const line = [];
    for (let j = 0; j < width; j++) line.push(r[j] ?? '');
    out.push(line);
  }
  while (out.length && out[out.length - 1].every((x) => x === '')) out.pop();
  const warnings = ['Formatting, colours, merged cells and charts are not kept in CSV.'];
  if (formulas) warnings.unshift(`${formulas} formula cell(s) were exported as their last calculated values.`);
  return { rows: out, formulas, warnings };
}

/** Build an .xlsx from a 2D array. Numeric-looking strings become numbers unless keepText. */
export async function writeXlsx(rows, { sheetName = 'Sheet1', keepText = false } = {}) {
  const safeName = (sheetName || 'Sheet1').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1';
  let sheet = '';
  rows.forEach((r, i) => {
    let cells = '';
    r.forEach((v, j) => {
      if (v === '' || v == null) return;
      const ref = indexToCol(j) + (i + 1);
      const s = String(v);
      if (!keepText && (typeof v === 'number' || /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(s))) cells += `<c r="${ref}"><v>${s}</v></c>`;
      else cells += `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(s)}</t></is></c>`;
    });
    sheet += `<row r="${i + 1}">${cells}</row>`;
  });
  const files = [
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escapeXml(safeName)}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
    { name: 'xl/worksheets/sheet1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheet}</sheetData></worksheet>` },
  ];
  return zip(files);
}
