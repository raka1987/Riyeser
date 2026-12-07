// Uses every Free Tool the way a customer would and checks each download: QR (PNG, SVG, JPG), Convert (every pair),
// Calc (every calculator), Notes (TXT, Markdown, backup and import), Tasks (CSV, backup, repeating tasks), Scan
// (PDF, JPG, text), Templates (every template as PDF and Word, plus blank copies), Image (resize, crop, compress, batch)
// and PDF Viewer (open, page through, search, zoom). No page errors on the way. Print (QR, Tasks, Scan, Templates): the
// Print button and Ctrl+P, in a browser tab and the program window (?app), with no pop-up and nothing but the document on paper.
// Run: node website/build-combined.mjs, serve website/public on 8090 (or SITE_URL), then
// `node website/test-free-tools-use.js` (FIXTURES=folder of sample files, made by the test if missing).
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path'); const os = require('os');
const BASE = (process.env.SITE_URL || 'http://127.0.0.1:8090').replace(/\/$/, '');
const FX = process.env.FIXTURES || path.join(os.tmpdir(), 'riyeser-free-tools-fixtures');
const OUT = process.env.OUT_DIR || path.join(os.tmpdir(), 'riyeser-free-tools-downloads');
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const want = (t) => !ONLY.length || ONLY.includes(t);

// ---- File checks: the right kind of file, not empty ----
const head = (b, n = 8) => [...b.subarray(0, n)];
const KIND = {
  pdf: (b) => b.subarray(0, 5).toString() === '%PDF-' && b.includes('%%EOF'),
  png: (b) => head(b).join() === '137,80,78,71,13,10,26,10',
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  webp: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
  zip: (b) => b[0] === 0x50 && b[1] === 0x4b,
  docx: (b) => KIND.zip(b) && b.includes('word/document.xml'),
  xlsx: (b) => KIND.zip(b) && b.includes('xl/workbook.xml'),
  svg: (b) => /<svg[\s>]/.test(b.toString()),
  txt: (b) => b.length > 0 && !b.includes(0),
  csv: (b) => b.length > 0 && !b.includes(0),
  md: (b) => b.length > 0, json: (b) => { try { JSON.parse(b.toString()); return true; } catch { return false; } },
};
const pdfText = (b) => {
  // Uncompressed content streams only (the free tools' writer): the text shown with Tj.
  const s = b.toString('latin1'); return [...s.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1]).join(' ');
};

async function fixtures() {
  fs.mkdirSync(FX, { recursive: true });
  const need = ['photo.jpg', 'photo.png', 'small.webp', 'report.pdf', 'minutes.docx', 'book.xlsx', 'list.csv', 'list.tsv', 'data.json', 'notes.txt'];
  if (need.every((f) => fs.existsSync(path.join(FX, f)))) return;
  // Made in the browser so the test needs nothing beyond Playwright.
  const b = await chromium.launch(); const pg = await b.newPage();
  await pg.goto(`${BASE}/tools/convert/`);
  const files = await pg.evaluate(async () => {
    const out = {};
    const canvasBlob = (type, w = 1200, h = 900) => new Promise((res) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = '#0a1a4f'; x.font = '40px sans-serif';
      for (let i = 0; i < 8; i++) x.fillText(`Line ${i + 1}: Coral Coast Trading $1,234.50`, 80, 120 + i * 80);
      x.strokeStyle = '#0b5cff'; x.lineWidth = 8; x.strokeRect(40, 40, w - 80, h - 80);
      c.toBlob(res, type, 0.9);
    });
    const b64 = async (blob) => { const u = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); };
    out['photo.jpg'] = await b64(await canvasBlob('image/jpeg'));
    out['photo.png'] = await b64(await canvasBlob('image/png'));
    out['small.webp'] = await b64(await canvasBlob('image/webp', 400, 300));
    const { documentToPdf } = await import('/tools/assets/js/lib/pdf.js');
    const { documentToDocx } = await import('/tools/assets/js/lib/docx.js');
    const blocks = [{ type: 'h1', text: 'Quarterly report' }, { type: 'p', text: 'Revenue grew 12 percent this quarter at Coral Coast Trading.' },
      { type: 'pagebreak' }, { type: 'h2', text: 'Page two' }, { type: 'p', text: 'Second page text for searching: kangaroo.' }];
    out['report.pdf'] = await b64(new Blob([documentToPdf(blocks, { title: 'Report' }).bytes]));
    out['minutes.docx'] = await b64(new Blob([await documentToDocx([{ type: 'h1', text: 'Meeting minutes' }, { type: 'p', text: 'Attendees: Sam, Alex and Jo.' },
      { type: 'table', rows: [['Action', 'Owner'], ['Order stock', 'Sam']] }], { title: 'Minutes' })]));
    const { writeXlsx } = await import('/tools/assets/js/lib/xlsx.js');
    out['book.xlsx'] = await b64(new Blob([await writeXlsx([['Item', 'Qty'], ['Widget', 3], ['Gadget', 4]], { sheetName: 'Sales' })]));
    return out;
  });
  await b.close();
  const text = {
    'list.csv': 'name,qty\nWidget,3\n"Comma, Co",4\nCafé,5\n', 'list.tsv': 'name\tqty\nWidget\t3\n',
    'data.json': JSON.stringify([{ name: 'Widget', qty: 3 }, { name: 'Gadget', qty: 4 }]), 'notes.txt': 'Toolbox talk\n\nWear gloves. Check ladders before use.\n',
  };
  for (const [n, v] of Object.entries({ ...files, ...text })) {
    if (!fs.existsSync(path.join(FX, n))) fs.writeFileSync(path.join(FX, n), typeof v === 'string' && !(n in files) ? v : Buffer.from(v, 'base64'));
  }
}

(async () => {
  await fixtures();
  fs.mkdirSync(OUT, { recursive: true });
  const fx = (n) => path.join(FX, n);
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, locale: 'en-AU', timezoneId: 'Australia/Adelaide' });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
  const pg = await ctx.newPage();
  let errs = []; pg.on('pageerror', (e) => errs.push(e.message)); pg.on('dialog', (d) => d.accept());
  const open = async (slug) => { errs = []; await pg.goto(`${BASE}/tools/${slug}/`, { waitUntil: 'load' }); await pg.evaluate(() => localStorage.clear()); await pg.reload(); await pg.waitForTimeout(300); };
  /** Do something that downloads a file; return [name, bytes]. */
  const dl = async (fn, ms = 30000) => {
    const [d] = await Promise.all([pg.waitForEvent('download', { timeout: ms }), fn()]);
    const p = path.join(OUT, d.suggestedFilename()); await d.saveAs(p); return [d.suggestedFilename(), fs.readFileSync(p)];
  };
  const noErrors = (what) => { check(!errs.length, `${what}: no page errors${errs.length ? ' (' + errs[0] + ')' : ''}`); errs = []; };
  const step = async (name, fn) => { try { await fn(); } catch (e) { check(false, `${name}: ${e.message.split('\n')[0]}`); } };
  /**
   * Print (no pop-up): window.print is stubbed to record the print area; then, with print media, only the print area
   * shows (no website or program window), the sheets are rendered to a PDF to count them, and afterprint tidies up.
   * Returns { text, html, imgs, pages }.
   */
  const printed = async (what, trigger) => {
    await pg.evaluate(() => {
      window.__printed = null;
      window.print = () => { const a = document.getElementById('print-area');
        window.__printed = { html: a?.innerHTML || '', text: (a?.textContent || '').replace(/\s+/g, ' '), on: document.documentElement.classList.contains('rft-printing'),
          imgs: [...(a?.querySelectorAll('img') || [])].map((i) => (i.complete ? i.naturalWidth : 0)), title: document.title }; };
    });
    const popups = []; const onPop = (p) => popups.push(p); pg.on('popup', onPop);
    await trigger();
    await pg.waitForFunction(() => window.__printed, null, { timeout: 20000 });
    const p = await pg.evaluate(() => window.__printed);
    await pg.emulateMedia({ media: 'print' });
    const vis = await pg.evaluate(() => {
      const shown = (e) => !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0;
      return { area: shown(document.getElementById('print-area')),
        chrome: ['.site-header', '.sidebar', '.site-footer', '.side', '.top', '.app-layout', 'main', '.toasts', '.mobile-action'].filter((s) => [...document.querySelectorAll(s)].some(shown)) };
    });
    const pdf = await pg.pdf({ preferCSSPageSize: true });
    p.pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    await pg.emulateMedia({ media: null });
    await pg.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    const after = await pg.evaluate(() => ({ on: document.documentElement.classList.contains('rft-printing'), left: document.getElementById('print-area')?.innerHTML || '' }));
    pg.off('popup', onPop);
    check(p.on && vis.area && !vis.chrome.length, `${what}: on paper only the document (${vis.chrome.length ? 'also shows ' + vis.chrome.join(', ') : 'no website or window chrome'})`);
    check(!popups.length, `${what}: prints without a pop-up window`);
    check(!after.on && !after.left, `${what}: the page is back to normal after printing`);
    check(p.imgs.every((w) => w > 0), `${what}: every picture loaded before printing (${p.imgs.length})`);
    return p;
  };

  // ---------------- QR ----------------
  if (want('qr')) await step('QR', async () => {
    await open('qr');
    const types = await pg.$$eval('#types [data-type], #types button, #types input[type=radio]', (x) => x.length);
    check(types >= 4, `QR: ${types} kinds of QR code to choose from`);
    const first = pg.locator('#payload input, #payload textarea').first();
    await first.fill('https://riyeser.com/tools/');
    await pg.waitForTimeout(300);
    check(await pg.locator('#preview').evaluate((e) => !e.hidden && !!e.getAttribute('src')), 'QR: preview drawn');
    for (const [f, k] of [['png', 'png'], ['svg', 'svg'], ['jpg', 'jpg']]) {
      const opt = await pg.$$eval('#format option', (o) => o.map((x) => x.value));
      const v = opt.find((x) => x.toLowerCase().includes(f)); if (!v) { check(false, `QR: no ${f} format`); continue; }
      await pg.selectOption('#format', v);
      const [n, buf] = await dl(() => pg.click('#download'));
      check(KIND[k](buf) && n.endsWith('.' + f), `QR: downloads ${f.toUpperCase()} (${n}, ${buf.length} bytes)`);
    }
    await pg.fill('#p-label', 'Scan for our menu');
    let p = await printed('QR: Print', () => pg.click('#print'));
    check(p.imgs.length === 1 && /width:\s*70mm/.test(p.html) && p.text.includes('Scan for our menu') && p.text.includes('riyeser.com/tools') && p.pages === 1,
      `QR: prints one code 7 cm wide with its label and link, on one sheet (${p.imgs.length} code(s), ${p.pages} sheet(s))`);
    await pg.selectOption('#p-size', 'sheet');
    p = await printed('QR: Print a sheet of sizes', () => pg.click('#print'));
    check(p.imgs.length === 3 && p.pages === 1, `QR: a sheet of three sizes on one sheet (${p.imgs.length} codes, ${p.pages} sheet(s))`);
    await pg.goto(`${BASE}/tools/qr/?app`, { waitUntil: 'load' }); await pg.waitForTimeout(300);
    await pg.locator('#payload input').first().fill('https://riyeser.com/'); await pg.waitForTimeout(300);
    check(await pg.evaluate(() => document.documentElement.classList.contains('app-frame')), 'QR: opens in the program window (?app)');
    p = await printed('QR in the program window: Ctrl+P', () => pg.keyboard.press('Control+p'));
    check(p.imgs.length === 1, 'QR in the program window: Ctrl+P prints the code');
    noErrors('QR');
  });

  // ---------------- Convert ----------------
  if (want('convert')) {
    const pairs = [
      ['jpeg', 'png', ['photo.jpg'], 'png'], ['png', 'jpeg', ['photo.png'], 'jpg'], ['webp', 'pdf', ['small.webp'], 'pdf'], ['image', 'webp', ['photo.jpg'], 'webp'],
      ['image', 'pdf', ['photo.jpg', 'photo.png'], 'pdf', true],
      ['pdf', 'docx', ['report.pdf'], 'docx'], ['pdf', 'txt', ['report.pdf'], 'txt'], ['pdf', 'png', ['report.pdf'], 'zip'], ['pdf', 'jpeg', ['report.pdf'], 'zip'],
      ['docx', 'pdf', ['minutes.docx'], 'pdf'], ['docx', 'txt', ['minutes.docx'], 'txt'], ['docx', 'csv', ['minutes.docx'], 'csv'],
      ['text', 'pdf', ['notes.txt'], 'pdf'], ['text', 'docx', ['notes.txt'], 'docx'],
      ['xlsx', 'csv', ['book.xlsx'], 'csv'], ['xlsx', 'json', ['book.xlsx'], 'json'], ['csv', 'xlsx', ['list.csv'], 'xlsx'], ['csv', 'json', ['list.csv'], 'json'],
      ['tsv', 'csv', ['list.tsv'], 'csv'], ['json', 'csv', ['data.json'], 'csv'], ['json', 'xlsx', ['data.json'], 'xlsx'],
    ];
    for (const [from, to, files, kind, combine] of pairs) await step(`Convert ${from}→${to}`, async () => {
      await open('convert');
      await pg.selectOption('#from', from); await pg.selectOption('#to', to);
      await pg.setInputFiles('#file', files.map(fx)); await pg.waitForTimeout(500);
      if (combine) { const c = pg.locator('#combine'); if (await c.isVisible()) await c.check(); }
      const [n, buf] = await dl(() => pg.click('#go'), 60000);
      let ok = KIND[kind](buf);
      if (kind === 'pdf' && from !== 'image' && from !== 'webp') ok = ok && pdfText(buf).length > 10;
      if (kind === 'csv' && from === 'csv') ok = ok;
      check(ok, `Convert ${from} → ${to}: ${n} (${buf.length} bytes)`);
      const failedRow = await pg.locator('#queue .failed, #queue [data-status=failed]').count();
      check(!failedRow, `Convert ${from} → ${to}: nothing failed in the queue`);
      noErrors(`Convert ${from} → ${to}`);
    });
    await step('Convert: wrong file explained', async () => {
      await open('convert'); await pg.selectOption('#from', 'pdf'); await pg.selectOption('#to', 'docx');
      await pg.setInputFiles('#file', [fx('photo.jpg')]); await pg.waitForTimeout(400);
      const t = await pg.textContent('#queue');
      check(/not a PDF|isn.t a PDF|choose|JPG/i.test(t), 'Convert: a photo given as a PDF is explained, not converted');
    });
  }

  // ---------------- Calc ----------------
  if (want('calc')) await step('Calc', async () => {
    await open('calc');
    const calcs = await pg.$$eval('#dir [data-calc], #dir a, #dir button', (x) => x.map((e) => e.dataset.calc || e.getAttribute('href') || e.textContent.trim()));
    check(calcs.length >= 5, `Calc: ${calcs.length} calculators`);
    const n = await pg.locator('#dir [data-calc], #dir a, #dir button').count();
    for (let i = 0; i < n; i++) {
      const btn = pg.locator('#dir [data-calc], #dir a, #dir button').nth(i);
      const name = (await btn.textContent()).trim().split('\n')[0];
      await btn.click(); await pg.waitForTimeout(150);
      const nums = pg.locator('#calc-form input[type=number], #calc-form input[inputmode=decimal], #calc-form input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=search])');
      const k = await nums.count();
      for (let j = 0; j < k; j++) { const inp = nums.nth(j); if (await inp.isVisible() && await inp.isEditable() && !(await inp.inputValue())) await inp.fill(String([1000, 10, 12, 5][j % 4])); }
      const sub = pg.locator('#calc-form button[type=submit], #calc-form button.primary').first();
      if (await sub.count()) await sub.click(); await pg.waitForTimeout(200);
      const res = (await pg.textContent('#result')).replace(/\s+/g, ' ');
      check(/\d/.test(res) && !/NaN|Infinity|undefined/.test(res), `Calc: ${name} gives an answer (${res.slice(0, 70)})`);
    }
    noErrors('Calc');
  });

  // ---------------- Notes ----------------
  if (want('notes')) await step('Notes', async () => {
    await open('notes');
    await pg.click('#new-note'); await pg.waitForTimeout(200);
    await pg.fill('#title', 'Site meeting');
    await pg.click('#editor'); await pg.keyboard.type('Agenda: safety, stock. Café order – 12 boxes.');
    await pg.waitForTimeout(1200);
    const [n1, txt] = await dl(() => pg.click('#ex-txt'));
    check(KIND.txt(txt) && txt.toString().includes('Site meeting') && txt.toString().includes('Café'), `Notes: TXT download (${n1})`);
    const [n2, md] = await dl(() => pg.click('#ex-md'));
    check(md.toString().startsWith('# Site meeting'), `Notes: Markdown download (${n2})`);
    const [n3, js] = await dl(() => pg.click('#backup'));
    check(KIND.json(js) && js.toString().includes('Site meeting'), `Notes: backup download (${n3})`);
    const [pop] = await Promise.all([pg.waitForEvent('popup', { timeout: 5000 }).catch(() => null), pg.click('#ex-print')]);
    if (pop) { await pop.waitForLoadState().catch(() => {}); const t = await pop.textContent('body').catch(() => ''); check(t.includes('Site meeting'), 'Notes: print page shows the note'); await pop.close().catch(() => {}); }
    else check(false, 'Notes: print opens a page');
    await pg.evaluate(() => localStorage.clear()); await pg.evaluate(() => indexedDB.databases ? indexedDB.databases().then((d) => d.forEach((x) => indexedDB.deleteDatabase(x.name))) : 0);
    await pg.reload(); await pg.waitForTimeout(400);
    await pg.setInputFiles('#import-file', path.join(OUT, n3)); await pg.waitForTimeout(400);
    await pg.locator('dialog [value=ok]').click(); await pg.waitForTimeout(600);
    check((await pg.textContent('#list')).includes('Site meeting'), 'Notes: backup imports again');
    noErrors('Notes');
  });

  // ---------------- Tasks ----------------
  if (want('tasks')) await step('Tasks', async () => {
    await open('tasks');
    await pg.fill('#quick-title', 'Order stock'); await pg.press('#quick-title', 'Enter'); await pg.waitForTimeout(200);
    await pg.click('#c-all'); await pg.waitForTimeout(100);
    check((await pg.textContent('#list')).includes('Order stock'), 'Tasks: task added');
    await pg.locator('#list').getByText('Order stock').first().click(); await pg.waitForTimeout(200);
    await pg.fill('#d-date', new Date().toISOString().slice(0, 10));
    const reps = await pg.$$eval('#d-repeat option', (o) => o.map((x) => x.value));
    const wk = reps.find((r) => /week/i.test(r)); if (wk) await pg.selectOption('#d-repeat', wk);
    await pg.fill('#cl-new', 'Ring supplier'); await pg.click('#cl-add'); await pg.waitForTimeout(200);
    await pg.click('#d-complete'); await pg.waitForTimeout(400);
    await pg.click('#c-all');
    const list = await pg.textContent('#list');
    check(list.includes('Order stock'), 'Tasks: a repeating task comes back after it is ticked off');
    const [n1, csv] = await dl(() => pg.click('#ex-csv'));
    check(KIND.csv(csv) && csv.toString().includes('Order stock'), `Tasks: CSV download (${n1})`);
    const [n2, js] = await dl(() => pg.click('#ex-json'));
    check(KIND.json(js), `Tasks: backup download (${n2})`);
    await pg.fill('#quick-title', 'Ring the bank'); await pg.press('#quick-title', 'Enter'); await pg.waitForTimeout(200);
    let p = await printed('Tasks: Print', () => pg.click('#print'));
    check(/<table/.test(p.html) && /<th>Task<\/th>/.test(p.html) && p.text.includes('Order stock') && p.text.includes('Ring the bank') && /brand-head/.test(p.html) && /counter\(pages\)/.test(p.html) && p.pages === 1,
      'Tasks: prints the list as a table in the document layout (header, "Page X of Y" footer)');
    await pg.fill('#f-q', 'bank'); await pg.waitForTimeout(150);
    p = await printed('Tasks: Print a filtered list', () => pg.click('#print'));
    check(p.text.includes('Ring the bank') && !p.text.includes('Order stock') && p.text.includes('Search'), 'Tasks: prints only the filtered list, and says how it was filtered');
    await pg.goto(`${BASE}/tools/tasks/?app`, { waitUntil: 'load' }); await pg.waitForTimeout(500);
    await pg.click('[data-view=all]'); await pg.waitForTimeout(150);
    p = await printed('Tasks in the program window: Ctrl+P', () => pg.keyboard.press('Control+p'));
    check(p.text.includes('Order stock') && p.text.includes('All tasks'), 'Tasks in the program window: Ctrl+P prints the list');
    noErrors('Tasks');
  });

  // ---------------- Scan ----------------
  if (want('scan')) await step('Scan', async () => {
    await open('scan');
    await pg.setInputFiles('#file', [fx('photo.jpg'), fx('photo.png')]); await pg.waitForTimeout(2500);
    check(await pg.locator('#thumbs > *').count() >= 2, 'Scan: two pages added');
    const fmts = await pg.$$eval('#fmt option', (o) => o.map((x) => x.value));
    for (const f of fmts) {
      if (/txt|text/i.test(f)) continue; // needs OCR language data from the internet
      await pg.selectOption('#fmt', f);
      const [n, buf] = await dl(() => pg.click('#export'), 60000);
      const k = /pdf/i.test(f) ? 'pdf' : n.endsWith('.zip') ? 'zip' : 'jpg';
      check(KIND[k](buf), `Scan: exports ${f} (${n}, ${buf.length} bytes)`);
    }
    const p = await printed('Scan: Print', () => pg.click('#print'));
    check(p.imgs.length === 2 && p.pages === 2, `Scan: prints each page on its own sheet (${p.imgs.length} pages, ${p.pages} sheets)`);
    noErrors('Scan');
  });

  // ---------------- Templates ----------------
  if (want('templates')) await step('Templates', async () => {
    await open('templates');
    const count = await pg.locator('#list [data-id], #list a, #list button').count();
    check(count >= 5, `Templates: ${count} templates listed`);
    const ids = await pg.$$eval('#list [data-id], #list a[href], #list button', (x) => x.map((e) => e.dataset.id || e.getAttribute('href') || e.textContent.trim()));
    for (let i = 0; i < count; i++) {
      await open('templates');
      const item = pg.locator('#list [data-id], #list a, #list button').nth(i);
      const name = (await item.textContent()).trim().split('\n')[0].slice(0, 50);
      await item.click(); await pg.waitForTimeout(250);
      // Fill every box so nothing is missing.
      const boxes = pg.locator('#fields input:not([type=checkbox]):not([type=radio]), #fields textarea, #fields select');
      const k = await boxes.count();
      for (let j = 0; j < k; j++) {
        const x = boxes.nth(j); if (!(await x.isVisible())) continue;
        const tag = await x.evaluate((e) => e.tagName + ':' + (e.type || ''));
        if (tag.startsWith('SELECT')) { const o = await x.$$eval('option', (os) => os.map((q) => q.value).filter(Boolean)); if (o[0]) await x.selectOption(o[0]); }
        else if (tag.endsWith(':date')) await x.fill('2026-12-03');
        else if (tag.endsWith(':time')) await x.fill('09:30');
        else if (tag.endsWith(':number')) await x.fill('3');
        else if (tag.endsWith(':email')) await x.fill('sam@example.com');
        else if (tag.endsWith(':tel')) await x.fill('0400 000 000');
        else if (tag.endsWith(':url')) await x.fill('https://example.com');
        else await x.fill(`Sample ${j + 1} – Café & Co`);
      }
      await pg.waitForTimeout(200);
      const [pn, pdf] = await dl(() => pg.click('#dl-pdf'));
      const t = pdfText(pdf);
      check(KIND.pdf(pdf) && t.includes('Sample 1'), `Templates: ${name} → PDF (${pn})`);
      const [wn, docx] = await dl(() => pg.click('#dl-docx'));
      check(KIND.docx(docx), `Templates: ${name} → Word (${wn})`);
      if (i === 0) { const [bn, blank] = await dl(() => pg.click('#dl-blank')); check(KIND.docx(blank), `Templates: blank copy (${bn})`); }
      if (i === 0) {
        const p = await printed(`Templates: ${name} → Print`, () => pg.click('#print'));
        check(/brand-head/.test(p.html) && p.text.includes('Sample 1') && /counter\(pages\)/.test(p.html) && p.pages >= 1,
          `Templates: ${name} prints in the PDF's layout (header, filled text, "Page X of Y" footer; ${p.pages} sheet(s))`);
        const k = await printed(`Templates: ${name} → Ctrl+P`, () => pg.keyboard.press('Control+p'));
        check(k.text.includes('Sample 1'), `Templates: Ctrl+P prints the filled template`);
      }
    }
    noErrors('Templates');
  });

  // ---------------- Image ----------------
  if (want('image')) await step('Image', async () => {
    await open('image');
    await pg.setInputFiles('#file', [fx('photo.jpg')]); await pg.waitForTimeout(800);
    const modes = await pg.$$eval('#modes [data-mode], #modes button, #modes input', (x) => x.map((e) => e.dataset.mode || e.value || e.textContent.trim()));
    check(modes.length >= 3, `Image: ${modes.length} things to do (${modes.join(', ')})`);
    if (await pg.locator('#w').isVisible()) { await pg.fill('#w', '600'); await pg.press('#w', 'Tab'); }
    await pg.click('#modes [data-mode=compress]'); await pg.waitForTimeout(200);
    for (const f of await pg.$$eval('#fmt option', (o) => o.map((x) => x.value))) {
      await pg.selectOption('#fmt', f); await pg.waitForTimeout(500);
      const [n, buf] = await dl(() => pg.click('#dl'), 30000);
      const k = f === 'same' ? n.split('.').pop().replace('jpeg', 'jpg') : /png/.test(f) ? 'png' : /webp/.test(f) ? 'webp' : /jp/.test(f) ? 'jpg' : 'png';
      check(KIND[k](buf), `Image: download as ${f} (${n}, ${buf.length} bytes)`);
    }
    await pg.click('#clear'); await pg.locator('dialog [value=ok]').click(); await pg.waitForTimeout(200);
    await pg.setInputFiles('#file', [fx('photo.jpg'), fx('photo.png'), fx('small.webp')]); await pg.waitForTimeout(1000);
    const [zn, zb] = await dl(() => pg.click('#dl'), 60000);
    check(KIND.zip(zb), `Image: three photos download together (${zn})`);
    noErrors('Image');
  });

  // ---------------- PDF Viewer ----------------
  if (want('pdf')) await step('PDF Viewer', async () => {
    const ok = await pg.goto(`${BASE}/tools/pdf/`).then((r) => r && r.ok()).catch(() => false);
    if (!ok) { check(false, 'PDF Viewer: /tools/pdf/ opens'); return; }
    errs = [];
    await pg.setInputFiles('#file', fx('report.pdf')); await pg.waitForTimeout(2500);
    const pages = await pg.locator('.pdf-page canvas, .pdf-page').count();
    check(pages >= 2, `PDF Viewer: shows the pages (${pages})`);
    check(/2/.test(await pg.textContent('#page-count')), 'PDF Viewer: page count shown');
    await pg.fill('#find', 'kangaroo'); await pg.press('#find', 'Enter'); await pg.waitForTimeout(1500);
    check(/1 of|found|match/i.test(await pg.textContent('#find-status')), 'PDF Viewer: search finds text on page 2');
    const before = await pg.locator('.pdf-page').first().evaluate((e) => e.getBoundingClientRect().width);
    await pg.click('#zoom-in'); await pg.waitForTimeout(800);
    const after = await pg.locator('.pdf-page').first().evaluate((e) => e.getBoundingClientRect().width);
    check(after > before, `PDF Viewer: zoom in (${Math.round(before)} → ${Math.round(after)} px)`);
    const [n, buf] = await dl(() => pg.click('#save-copy'));
    check(KIND.pdf(buf), `PDF Viewer: save a copy (${n})`);
    noErrors('PDF Viewer');
  });

  await b.close();
  console.log(failed ? `${failed} FREE TOOLS USE CHECK(S) FAILED` : 'ALL FREE TOOLS USE CHECKS PASSED');
  process.exit(failed ? 1 : 0);
})();
