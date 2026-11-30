// Document conversions for Riyeser Convert: PDF → Word/Text/JPG/PNG, Word (.docx) → PDF/Text/CSV,
// Text → PDF/Word, images → PDF. Text-level conversions: they keep words, headings, lists and tables,
// not exact page layout, fonts or pictures (the Riyeser PDF program does layout-faithful conversion).
import { unzip, zip } from './zip.js';
import { parseXml, child, kids } from './xml.js';
import { documentToDocx } from './docx.js';
import { documentToPdf, imagesToPdf } from './pdf.js';
import { toCsv } from './csv.js';

export class DocError extends Error {}
const dec = new TextDecoder();

// ---------- PDF (via Mozilla pdf.js, same copy as riyeser.com's other pages) ----------
let pdfjs = null;
async function loadPdfJs() {
  if (pdfjs) return pdfjs;
  pdfjs = await import(new URL('../../vendor/pdfjs/pdf.min.mjs', import.meta.url).href);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  return pdfjs;
}
async function openPdf(bytes, password) {
  const lib = await loadPdfJs();
  try {
    const task = lib.getDocument({
      data: bytes, password, isEvalSupported: false,
      cMapUrl: new URL('../../vendor/pdfjs/cmaps/', import.meta.url).href, cMapPacked: true,
      standardFontDataUrl: new URL('../../vendor/pdfjs/standard_fonts/', import.meta.url).href,
    });
    const doc = await task.promise;
    doc.close = () => (typeof doc.destroy === 'function' ? doc.destroy() : task.destroy()); // API differs between pdf.js versions
    return doc;
  } catch (e) {
    if (e?.name === 'PasswordException') throw new DocError('This PDF is password-protected. Remove the password in the program that made it, then try again.');
    throw new DocError('This PDF could not be opened. It may be damaged.');
  }
}

/** Reading-order lines from one PDF page: [{text, size, x, y}] (top to bottom). */
async function pageLines(page) {
  const tc = await page.getTextContent();
  const items = tc.items.filter((i) => i.str !== undefined && (i.str.trim() || i.hasEOL));
  const lines = [];
  for (const it of items) {
    const [a, b, , , x, y] = it.transform; const size = Math.hypot(a, b) || it.height || 10;
    if (!it.str.trim()) continue;
    let line = lines.find((l) => Math.abs(l.y - y) < size * 0.5);
    if (!line) { line = { y, size, parts: [] }; lines.push(line); }
    line.parts.push({ x, w: it.width, str: it.str, size });
    line.size = Math.max(line.size, size);
  }
  lines.sort((p, q) => q.y - p.y);
  return lines.map((l) => {
    l.parts.sort((p, q) => p.x - q.x);
    let text = ''; let end = null;
    for (const p of l.parts) {
      if (end !== null && p.x - end > p.size * 0.2 && !/\s$/.test(text) && !/^\s/.test(p.str)) text += ' ';
      text += p.str; end = p.x + p.w;
    }
    return { text: text.replace(/\s+/g, ' ').trim(), size: l.size, x: l.parts[0].x, y: l.y };
  }).filter((l) => l.text);
}

// Bullets include the private-use glyphs Word/LibreOffice export from the Symbol and Wingdings fonts.
const BULLET = /^(?:[•●▪◦‣∙·\uf0a7\uf0b7\uf076\uf0d8\uf0fc\uf06e\uf0a8]\s*(?=\S)|(?:[-–*]|\(?\d{1,3}[.)]|\(?[a-z][.)])\s+)/;
/** Turn lines into document blocks: headings by size, list items by bullet, paragraphs by spacing. */
function linesToBlocks(pages) {
  const sizes = pages.flat().map((l) => Math.round(l.size)).sort((a, b) => a - b);
  const body = sizes[Math.floor(sizes.length / 2)] || 11;
  const blocks = [];
  pages.forEach((lines, pi) => {
    if (pi > 0 && blocks.length) blocks.push({ type: 'pagebreak' });
    let para = null; let prev = null;
    const flush = () => { if (para) { blocks.push(para); para = null; } };
    for (const l of lines) {
      const heading = l.size >= body * 1.25 && l.text.length < 120;
      if (heading) { flush(); blocks.push({ type: l.size >= body * 1.6 ? 'h1' : 'h2', text: l.text }); prev = l; continue; }
      if (BULLET.test(l.text)) { flush(); para = { type: 'li', text: l.text.replace(BULLET, '') }; prev = l; continue; }
      const gap = prev ? prev.y - l.y : 0;
      const newPara = !para || gap > l.size * 1.75 || (para.type === 'li' && l.x < prev.x - 2);
      if (newPara) { flush(); para = { type: 'p', text: l.text }; }
      else para.text = para.text.endsWith('-') && /^[a-z]/.test(l.text) ? para.text.slice(0, -1) + l.text : `${para.text} ${l.text}`;
      prev = l;
    }
    flush();
  });
  return blocks;
}

export async function pdfToBlocks(bytes, { onProgress } = {}) {
  const doc = await openPdf(bytes);
  if (doc.numPages > 500) throw new DocError('PDFs over 500 pages are too large to convert in the browser.');
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) { const pg = await doc.getPage(n); pages.push(await pageLines(pg)); pg.cleanup(); onProgress?.(n / doc.numPages); }
  const chars = pages.flat().reduce((a, l) => a + l.text.length, 0);
  const title = (await doc.getMetadata().catch(() => null))?.info?.Title || '';
  await doc.close();
  if (chars < 5) throw new DocError('No text found. This PDF is probably a scan (pictures of pages), so there are no words to copy into Word. Try PDF → JPG instead.');
  return { blocks: linesToBlocks(pages), pages: pages.length, title };
}

/** Render each page as an image. Returns [{name, blob}]. */
export async function pdfToImages(bytes, type = 'image/jpeg', { onProgress, maxSide = 3000 } = {}) {
  const doc = await openPdf(bytes);
  if (doc.numPages > 300) throw new DocError('PDFs over 300 pages are too large to turn into images here.');
  const out = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const v1 = page.getViewport({ scale: 1 });
    const scale = Math.min(2.5, maxSide / Math.max(v1.width, v1.height));
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, canvas: c, viewport: vp }).promise;
    out.push({ n, blob: await new Promise((r) => c.toBlob(r, type, 0.9)) });
    page.cleanup(); c.width = c.height = 0; onProgress?.(n / doc.numPages);
  }
  await doc.close();
  return out;
}

// ---------- Word (.docx) ----------
function runText(node) {
  let s = '';
  for (const c of node.children) {
    if (c.local === 't') s += c.text;
    else if (c.local === 'tab') s += '\t';
    else if (c.local === 'br' || c.local === 'cr') s += '\n';
    else if (c.local === 'noBreakHyphen') s += '-';
    else if (['delText', 'instrText', 'rPr', 'pPr', 'fldChar', 'footnoteReference', 'commentReference'].includes(c.local)) continue;
    else s += runText(c);
  }
  return s;
}
function paraBlock(p, styles) {
  const pPr = child(p, 'pPr');
  const styleId = pPr && child(pPr, 'pStyle')?.attrs['w:val'];
  const style = (styles[styleId] || styleId || '').toLowerCase();
  const text = runText(p).replace(/[  ]+$/g, '');
  if (!text.trim()) return null;
  if (/^(title|heading ?1)$/.test(style)) return { type: 'h1', text };
  if (/^heading ?\d|^subtitle$/.test(style)) return { type: 'h2', text };
  if ((pPr && child(pPr, 'numPr')) || /list/.test(style)) return { type: 'li', text };
  return { type: 'p', text };
}
function walkBody(node, styles, blocks, tables) {
  for (const c of node.children) {
    if (c.local === 'p') { const b = paraBlock(c, styles); if (b) blocks.push(b); }
    else if (c.local === 'tbl') {
      const rows = kids(c, 'tr').map((tr) => kids(tr, 'tc').map((tc) => kids(tc, 'p').map((p) => runText(p).trim()).filter(Boolean).join('\n')));
      if (rows.length) { blocks.push({ type: 'table', rows }); tables.push(rows); }
    } else if (['sdt', 'sdtContent', 'customXml', 'smartTag'].includes(c.local)) walkBody(c, styles, blocks, tables);
  }
}
export async function docxToBlocks(bytes) {
  let entries;
  try { entries = unzip(bytes); } catch { throw new DocError('This Word file is damaged or not a .docx file.'); }
  const docFile = entries.get('word/document.xml');
  if (!docFile) throw new DocError('This is not a Word (.docx) document.');
  const styles = {};
  const st = entries.get('word/styles.xml');
  if (st) for (const s of parseXml(dec.decode(await st())).children[0]?.children || []) if (s.local === 'style') styles[s.attrs['w:styleId']] = child(s, 'name')?.attrs['w:val'] || '';
  const root = parseXml(dec.decode(await docFile()));
  const body = root.children[0] && child(root.children[0], 'body');
  if (!body) throw new DocError('This Word document has no content.');
  const blocks = []; const tables = [];
  walkBody(body, styles, blocks, tables);
  const core = entries.get('docProps/core.xml');
  let title = '';
  if (core) { const m = /<dc:title>([^<]*)<\/dc:title>/.exec(dec.decode(await core())); if (m) title = m[1]; }
  if (!blocks.length) throw new DocError('This Word document has no text to convert.');
  return { blocks, tables, title };
}

// ---------- Text ----------
export function textToBlocks(text) {
  const t = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  return t.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => ({ type: 'p', text: p }));
}
export function blocksToText(blocks) {
  return blocks.map((b) => {
    if (b.type === 'pagebreak') return '\f';
    if (b.type === 'li') return `• ${b.text}`;
    if (b.type === 'table') return b.rows.map((r) => r.join('\t')).join('\n');
    if (b.type === 'h1' || b.type === 'h2') return `${b.text}\n${(b.type === 'h1' ? '=' : '-').repeat(Math.min(60, b.text.length))}`;
    return b.text || '';
  }).join('\n\n').replace(/\n\n\f\n\n/g, '\n\n') + '\n';
}

/**
 * Convert one document. kind: 'pdf' | 'docx' | 'text'. to: 'docx' | 'pdf' | 'txt' | 'csv' | 'jpeg' | 'png'.
 * @returns {{blob:Blob, ext:string, warnings:string[]}}
 */
export async function convertDocument(kind, to, bytes, name, { onProgress, page = 'A4' } = {}) {
  const warnings = [];
  const title = name.replace(/\.[^.]+$/, '');
  if (kind === 'pdf' && (to === 'jpeg' || to === 'png')) {
    const imgs = await pdfToImages(bytes, `image/${to}`, { onProgress });
    const ext = to === 'jpeg' ? 'jpg' : 'png';
    if (imgs.length === 1) return { blob: imgs[0].blob, ext, warnings };
    const files = await Promise.all(imgs.map(async (i) => ({ name: `${title}-page-${String(i.n).padStart(3, '0')}.${ext}`, data: new Uint8Array(await i.blob.arrayBuffer()), compress: false })));
    warnings.push(`${imgs.length} pages saved as separate images in one ZIP file.`);
    return { blob: new Blob([await zip(files)], { type: 'application/zip' }), ext: `${ext}.zip`, warnings };
  }
  let doc;
  if (kind === 'pdf') { doc = await pdfToBlocks(bytes, { onProgress }); warnings.push('Text, headings and lists are kept. Pictures, columns, tables and exact layout are not — check the result.'); }
  else if (kind === 'docx') { doc = await docxToBlocks(bytes); if (to !== 'csv' && to !== 'txt') warnings.push('Text, headings, lists and tables are kept in a simple layout. Pictures, fonts, headers and footers are not.'); }
  else if (kind === 'text') {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw new DocError('Text files must be UTF-8. Re-save the file as UTF-8 and try again.'); }
    doc = { blocks: textToBlocks(text), tables: [], title: '' };
    if (!doc.blocks.length) throw new DocError('This text file is empty.');
  } else throw new DocError('Unsupported document.');
  const meta = { title: doc.title || title, page };
  if (to === 'docx') return { blob: new Blob([await documentToDocx(doc.blocks, meta)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), ext: 'docx', warnings };
  if (to === 'pdf') {
    const { bytes: pdf, unsupported } = documentToPdf(doc.blocks, meta);
    if (unsupported.length) warnings.push(`Some characters (${unsupported.slice(0, 6).join(' ')}) can't be shown with the PDF's standard font and were replaced with "?".`);
    return { blob: new Blob([pdf], { type: 'application/pdf' }), ext: 'pdf', warnings };
  }
  if (to === 'txt') return { blob: new Blob([blocksToText(doc.blocks)], { type: 'text/plain;charset=utf-8' }), ext: 'txt', warnings };
  if (to === 'csv') {
    if (!doc.tables.length) throw new DocError('This Word document has no tables. CSV needs a table — use Word → Text instead.');
    if (doc.tables.length === 1) return { blob: new Blob([toCsv(doc.tables[0])], { type: 'text/csv;charset=utf-8' }), ext: 'csv', warnings };
    const files = doc.tables.map((t, i) => ({ name: `${title}-table-${i + 1}.csv`, data: toCsv(t) }));
    warnings.push(`${doc.tables.length} tables saved as separate CSV files in one ZIP file.`);
    return { blob: new Blob([await zip(files)], { type: 'application/zip' }), ext: 'csv.zip', warnings };
  }
  throw new DocError('Unsupported conversion.');
}

/** Several JPEG images into one PDF (one image per page). */
export function jpegsToPdf(jpegs, title) { return new Blob([imagesToPdf(jpegs.map((j) => ({ jpeg: j })), { title, margin: 0 })], { type: 'application/pdf' }); }
