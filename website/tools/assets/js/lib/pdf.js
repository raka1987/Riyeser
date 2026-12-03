// Minimal PDF 1.4 writer: JPEG image pages and flowing text in the standard Helvetica fonts.
// Text is encoded as WinAnsi (Windows-1252); characters outside it are replaced and reported.

const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HELV_B = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

// Unicode -> Windows-1252 for the 0x80–0x9F block.
const CP1252 = { 0x20ac: 0x80, 0x201a: 0x82, 0x192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x2c6: 0x88, 0x2030: 0x89, 0x160: 0x8a, 0x2039: 0x8b, 0x152: 0x8c, 0x17d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x2dc: 0x98, 0x2122: 0x99, 0x161: 0x9a, 0x203a: 0x9b, 0x153: 0x9c, 0x17e: 0x9e, 0x178: 0x9f };

export function toWinAnsi(str, report) {
  const out = [];
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    if (cp === 9) { out.push(32, 32, 32, 32); continue; }
    if ((cp >= 32 && cp < 127) || (cp >= 0xa0 && cp <= 0xff)) out.push(cp);
    else if (CP1252[cp]) out.push(CP1252[cp]);
    else if (cp === 0x2212) out.push(45);
    else { out.push(63); if (report) report.add(ch); }
  }
  return out;
}
function charWidth(code, bold) {
  const t = bold ? HELV_B : HELV;
  if (code >= 32 && code <= 126) return t[code - 32];
  return 556;
}
export function textWidth(str, size, bold = false) {
  return toWinAnsi(str).reduce((a, c) => a + charWidth(c, bold), 0) * size / 1000;
}
function pdfString(codes) {
  let s = '(';
  for (const c of codes) {
    if (c === 40 || c === 41 || c === 92) s += '\\' + String.fromCharCode(c);
    else if (c < 32 || c > 126) s += '\\' + c.toString(8).padStart(3, '0');
    else s += String.fromCharCode(c);
  }
  return s + ')';
}
function wrap(text, size, maxW, bold) {
  const lines = [];
  for (const para of String(text).split(/\r?\n/)) {
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const test = line + w;
      if (textWidth(test, size, bold) <= maxW || line === '') {
        if (textWidth(test, size, bold) > maxW && line === '') {
          // Hard-break very long words.
          let chunk = '';
          for (const ch of w) {
            if (textWidth(chunk + ch, size, bold) > maxW) { lines.push(chunk); chunk = ''; }
            chunk += ch;
          }
          line = chunk;
        } else line = test;
      } else { lines.push(line.trimEnd()); line = w.trimStart(); }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

export const PAGE = { A4: [595.28, 841.89], Letter: [612, 792] };

class Writer {
  constructor() { this.objs = []; }
  add(body) { this.objs.push(body); return this.objs.length; }
  set(id, body) { this.objs[id - 1] = body; }
  reserve() { this.objs.push(null); return this.objs.length; }
  build(rootId, infoId) {
    const enc = new TextEncoder();
    const chunks = []; const offsets = []; let len = 0;
    const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'.replace(/[\u0080-ÿ]/g, (c) => c)); // binary marker as UTF-8 is fine
    this.objs.forEach((o, i) => {
      offsets.push(len);
      push(`${i + 1} 0 obj\n`);
      if (o instanceof Object && o.stream) {
        push(`<< ${o.dict} /Length ${o.stream.length} >>\nstream\n`); push(o.stream); push('\nendstream\nendobj\n');
      } else push(`${o}\nendobj\n`);
    });
    const xref = len;
    let x = `xref\n0 ${this.objs.length + 1}\n0000000000 65535 f \n`;
    for (const off of offsets) x += String(off).padStart(10, '0') + ' 00000 n \n';
    push(x + `trailer\n<< /Size ${this.objs.length + 1} /Root ${rootId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(len); let p = 0;
    for (const c of chunks) { out.set(c, p); p += c.length; }
    return out;
  }
}
const infoString = (s) => pdfString(toWinAnsi(String(s || '')));

/** Read width/height/components from a baseline or progressive JPEG. */
export function jpegInfo(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('Not a JPEG image.');
  let p = 2;
  while (p < bytes.length) {
    if (bytes[p] !== 0xff) { p++; continue; }
    const marker = bytes[p + 1];
    const len = (bytes[p + 2] << 8) | bytes[p + 3];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: (bytes[p + 5] << 8) | bytes[p + 6], width: (bytes[p + 7] << 8) | bytes[p + 8], components: bytes[p + 9] };
    }
    p += 2 + len;
  }
  throw new Error('JPEG size could not be read.');
}

/**
 * Build a PDF where each page is one JPEG, scaled to fit the page with margins.
 * @param {{jpeg:Uint8Array}[]} images
 */
export function imagesToPdf(images, { page = 'A4', margin = 0, fit = 'page', title = 'Scan' } = {}) {
  const w = new Writer();
  const catalog = w.reserve(); const pagesId = w.reserve();
  const info = w.add(`<< /Title ${infoString(title)} /Producer (Riyeser Free Tools) >>`);
  const kidsIds = [];
  for (const img of images) {
    const { width, height, components } = jpegInfo(img.jpeg);
    const cs = components === 1 ? '/DeviceGray' : components === 4 ? '/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]' : '/DeviceRGB';
    const imId = w.add({ dict: `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode`, stream: img.jpeg });
    let [pw, ph] = fit === 'image' ? [width * 0.75, height * 0.75] : PAGE[page] || PAGE.A4;
    if (fit !== 'image' && width > height) [pw, ph] = [ph, pw];
    const s = Math.min((pw - margin * 2) / width, (ph - margin * 2) / height);
    const dw = width * s, dh = height * s, x = (pw - dw) / 2, y = (ph - dh) / 2;
    const content = new TextEncoder().encode(`q ${dw.toFixed(2)} 0 0 ${dh.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)} cm /Im0 Do Q`);
    const cId = w.add({ dict: '', stream: content });
    kidsIds.push(w.add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pw.toFixed(2)} ${ph.toFixed(2)}] /Resources << /XObject << /Im0 ${imId} 0 R >> >> /Contents ${cId} 0 R >>`));
  }
  w.set(pagesId, `<< /Type /Pages /Kids [${kidsIds.map((k) => k + ' 0 R').join(' ')}] /Count ${kidsIds.length} >>`);
  w.set(catalog, `<< /Type /Catalog /Pages ${pagesId} 0 R /Lang (en) >>`);
  return w.build(catalog, info);
}

// Riyeser document colours (the programs' printed documents: rpro/static/app.css .brand-head, .tbl th, .brand-foot).
const INK = '0.059 0.114 0.239', MUTED = '0.357 0.404 0.502', LINE = '0.886 0.902 0.925', BAND = '0.969 0.973 0.98';
const rgb = (hex) => { const h = String(hex || '#102344').replace('#', ''); return [0, 2, 4].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(' '); };

/**
 * Lay out a document model into a text PDF, in the same layout as documents printed from Riyeser programs.
 * blocks: {type:'h1'|'h2'|'p'|'li'|'hr'|'table'|'sig'|'small', text?, rows?, kv?}  (kv: label | value rows, no header)
 * head: {business?, lines?: string[], title?, ref?, meta?: [label, value][], accent?}  the programs' document header:
 *   business on the left, the document's title in the accent colour on the right, and a rule under both.
 * @returns {{bytes:Uint8Array, unsupported:string[]}}
 */
export function documentToPdf(blocks, { title = 'Document', page = 'A4', margin = 56, lang = 'en', footer = '', head = null } = {}) {
  const [pw, ph] = PAGE[page] || PAGE.A4;
  const maxW = pw - margin * 2;
  const unsupported = new Set();
  const pages = []; let ops = []; let y = ph - margin;
  const newPage = () => { if (ops.length) pages.push(ops); ops = []; y = ph - margin; };
  const ensure = (h) => { if (y - h < margin + 20) newPage(); };
  const accent = rgb(head?.accent);
  const text = (str, x, yy, size, bold, color = INK) => {
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${color} rg ${x.toFixed(2)} ${yy.toFixed(2)} Td ${pdfString(toWinAnsi(str, unsupported))} Tj ET`);
  };
  const para = (str, size, bold, indent = 0, after = 6, color) => {
    const lh = size * 1.4;
    for (const line of wrap(str, size, maxW - indent, bold)) { ensure(lh); y -= lh; text(line, margin + indent, y + size * 0.3, size, bold, color); }
    y -= after;
  };
  const right = (str, yy, size, bold, color) => { const w = textWidth(str, size, bold); text(str, pw - margin - w, yy, size, bold, color); };
  if (head && (head.business || head.title || head.meta?.length)) {
    // Left: business and its lines. Right: title, reference and dates. Then the accent rule.
    let yl = y, yr = y; const half = maxW * 0.55;
    if (head.business) for (const ln of wrap(head.business, 13, half, true)) { yl -= 16; text(ln, margin, yl + 3, 13, true); }
    for (const l of head.lines || []) for (const ln of wrap(l, 9, half, false)) { yl -= 12.5; text(ln, margin, yl + 3, 9, false, MUTED); }
    if (head.title) for (const ln of wrap(head.title, 20, maxW * 0.45, true)) { yr -= 22; right(ln, yr + 4, 20, true, accent); }
    if (head.ref) { yr -= 15; right(head.ref, yr + 3, 11, true); }
    for (const [label, value] of head.meta || []) {
      yr -= 13; const v = String(value ?? ''); const lw = textWidth(label + '  ', 9, false);
      right(v, yr + 3, 9, false); text(label, pw - margin - textWidth(v, 9, false) - lw, yr + 3, 9, false, MUTED);
    }
    y = Math.min(yl, yr) - 12;
    ops.push(`${accent} RG 1.5 w ${margin} ${y.toFixed(2)} m ${(pw - margin).toFixed(2)} ${y.toFixed(2)} l S`);
    y -= 22;
  }
  for (const b of blocks) {
    switch (b.type) {
      case 'h1': ensure(40); para(b.text, 18, true, 0, 10); break;
      case 'h2': ensure(36); y -= 6; para(b.text, 13, true, 0, 4, head ? accent : undefined); break;
      case 'small': para(b.text, 8.5, false, 0, 6, MUTED); break;
      case 'li': {
        const size = 10.5; ensure(size * 1.4);
        text('•', margin + 6, y - size * 1.4 + size * 0.3, size, false);
        para(b.text, size, false, 18, 2); break;
      }
      case 'pagebreak': if (ops.length) newPage(); break;
      case 'hr': ensure(12); y -= 6; ops.push(`${LINE} RG 0.75 w ${margin} ${y.toFixed(2)} m ${(pw - margin).toFixed(2)} ${y.toFixed(2)} l S`); y -= 6; break;
      case 'sig': {
        ensure(48); y -= 34;
        ops.push(`${INK} RG 0.6 w ${margin} ${y.toFixed(2)} m ${(margin + 220).toFixed(2)} ${y.toFixed(2)} l S`);
        y -= 12; text(b.text || 'Signature', margin, y, 9, false, MUTED); y -= 8; break;
      }
      case 'table': {
        const rows = b.rows || []; if (!rows.length) break;
        const cols = Math.max(...rows.map((r) => r.length));
        const size = 9.5; const pad = 5;
        // Label | value rows (kv): a narrow muted label column, like the programs' detail lists. Otherwise the first
        // row is the heading: small grey capitals on a light band, like the programs' tables.
        const cw = Array.from({ length: cols }, (_, ci) => (b.kv && cols === 2 ? (ci ? maxW * 0.7 : maxW * 0.3) : maxW / cols));
        const cx = cw.map((_, ci) => margin + cw.slice(0, ci).reduce((a, w) => a + w, 0));
        rows.forEach((r, ri) => {
          const th = ri === 0 && !b.kv;
          const cellLines = Array.from({ length: cols }, (_, ci) => wrap(th ? String(r[ci] ?? '').toUpperCase() : r[ci] ?? '', th ? 8 : size, cw[ci] - pad * 2, th));
          const lh = (th ? 8 : size) * 1.35;
          const h = Math.max(...cellLines.map((l) => l.length)) * lh + pad * 2;
          ensure(h);
          if (th) ops.push(`${BAND} rg ${margin} ${(y - h).toFixed(2)} ${maxW.toFixed(2)} ${h.toFixed(2)} re f`);
          ops.push(`${LINE} RG 0.6 w ${margin} ${(y - h).toFixed(2)} m ${(margin + maxW).toFixed(2)} ${(y - h).toFixed(2)} l S`);
          if (ri === 0) ops.push(`${LINE} RG 0.6 w ${margin} ${y.toFixed(2)} m ${(margin + maxW).toFixed(2)} ${y.toFixed(2)} l S`);
          cellLines.forEach((lines, ci) => lines.forEach((ln, li) => text(ln, cx[ci] + pad, y - pad - lh * (li + 1) + (th ? 8 : size) * 0.3, th ? 8 : size, th, th || (b.kv && ci === 0) ? MUTED : INK)));
          y -= h;
        });
        y -= 10; break;
      }
      default: para(b.text || '', 10.5, false, 0, 6);
    }
  }
  newPage();
  if (!pages.length) pages.push([]);
  const w = new Writer();
  const catalog = w.reserve(); const pagesId = w.reserve();
  const info = w.add(`<< /Title ${infoString(title)} /Producer (Riyeser Free Tools) >>`);
  const f1 = w.add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = w.add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const enc = new TextEncoder();
  const kidIds = pages.map((p, i) => {
    // Footer like the programs' documents: a thin rule, the footer text on the left, the page on the right.
    const pageNo = `Page ${i + 1} of ${pages.length}`; const fy = margin - 24;
    const f = footer ? [`${LINE} RG 0.6 w ${margin} ${fy + 12} m ${(pw - margin).toFixed(2)} ${fy + 12} l S`,
      `BT /F1 8 Tf ${MUTED} rg ${margin} ${fy} Td ${pdfString(toWinAnsi(footer, unsupported))} Tj ET`,
      `BT /F1 8 Tf ${MUTED} rg ${(pw - margin - textWidth(pageNo, 8)).toFixed(2)} ${fy} Td ${pdfString(toWinAnsi(pageNo))} Tj ET`] : [];
    const c = w.add({ dict: '', stream: enc.encode(p.concat(f).join('\n')) });
    return w.add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`);
  });
  w.set(pagesId, `<< /Type /Pages /Kids [${kidIds.map((k) => k + ' 0 R').join(' ')}] /Count ${kidIds.length} >>`);
  w.set(catalog, `<< /Type /Catalog /Pages ${pagesId} 0 R /Lang (${lang}) /ViewerPreferences << /DisplayDocTitle true >> >>`);
  return { bytes: w.build(catalog, info), unsupported: [...unsupported] };
}
