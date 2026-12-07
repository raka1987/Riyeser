// Riyeser PDF Plus: Print… (Ctrl+P). What can be checked without Electron: reading the Pages box, the printer picked
// first, drawing only the chosen pages, the unsaved document going to a temporary file that is always removed (and
// never over the user's file), the hidden print window's settings, and the menu, button and Ctrl+P wiring.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
// Windows checks the files out with CRLF line endings: compare the code with plain \n so the same checks work there.
const src = (f) => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8').replace(/\r\n/g, '\n');
const P = () => import(pathToFileURL(path.join(ROOT, 'src', 'renderer', 'pdf-print.mjs')).href);
let pdfLib = null;
try { pdfLib = require('pdf-lib'); } catch { /* not installed here: the test that needs it is skipped */ }

// ---------------------------------------------------------------- a stand-in for Electron's hidden print window
const printed = [];
let printResult = [true, ''];
class FakeWindow {
  constructor(opts) { this.opts = opts; this.destroyed = false; const me = this;
    this.webContents = { print(o, cb) { printed.push({ options: o, html: me.html, file: me.file, show: me.opts.show }); setImmediate(() => cb(...printResult)); } }; }
  async loadFile(f) { this.file = f; this.html = fs.readFileSync(f, 'utf8'); }
  destroy() { this.destroyed = true; }
}
const realLoad = Module._load;
Module._load = function load(request, ...rest) { return request === 'electron' ? { BrowserWindow: FakeWindow } : realLoad.call(this, request, ...rest); };
const print = require('../src/pdf/print');
const tempLeft = (prefix) => fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith(prefix) && f.includes(`-${process.pid}-`));

// ---------------------------------------------------------------- the Pages box
test('Pages box: empty or "all" prints everything; ranges and single pages in any order, no repeats', async () => {
  const { parsePageRange } = await P();
  assert.strictEqual(parsePageRange('', 10), null);
  assert.strictEqual(parsePageRange('   ', 10), null);
  assert.strictEqual(parsePageRange('All', 10), null);
  assert.deepStrictEqual(parsePageRange('1-3, 5', 10), [1, 2, 3, 5]);
  assert.deepStrictEqual(parsePageRange('5, 1-3', 10), [1, 2, 3, 5]);
  assert.deepStrictEqual(parsePageRange('2-4,3-6;9', 10), [2, 3, 4, 5, 6, 9]);
  assert.deepStrictEqual(parsePageRange(' 7 ', 10), [7]);
  assert.deepStrictEqual(parsePageRange('4-2', 10), [2, 3, 4], 'a range typed backwards still works');
  assert.deepStrictEqual(parsePageRange('1 – 3', 10), [1, 2, 3], 'an en dash from Word works too');
  assert.deepStrictEqual(parsePageRange('8 to 10', 10), [8, 9, 10]);
  assert.deepStrictEqual(parsePageRange('1,,2,', 10), [1, 2]);
});

test('Pages box: plain-English errors for words, page 0 and pages past the end', async () => {
  const { parsePageRange } = await P();
  assert.throws(() => parsePageRange('first page', 10), /“first page” isn't a page number\. Type pages like 1-3, 5\./);
  assert.throws(() => parsePageRange('1-', 10), /isn't a page number/);
  assert.throws(() => parsePageRange('2.5', 10), /isn't a page number/);
  assert.throws(() => parsePageRange('0-2', 10), /Page numbers start at 1\./);
  assert.throws(() => parsePageRange('3-12', 10), /This PDF has only 10 pages\./);
  assert.throws(() => parsePageRange('2', 1), /This PDF has only 1 page\./);
});

test('Printer, copies and the message once it is sent', async () => {
  const { pickPrinter, copiesFrom, sentMessage } = await P();
  const list = [{ name: 'Brother', isDefault: false }, { name: 'HP LaserJet', isDefault: true }, { name: 'Canon', isDefault: false }];
  assert.strictEqual(pickPrinter(list, 'Canon'), 'Canon', 'the one used last time');
  assert.strictEqual(pickPrinter(list, 'Gone'), 'HP LaserJet', 'else Windows\' default');
  assert.strictEqual(pickPrinter([{ name: 'Brother' }], ''), 'Brother', 'else the first');
  assert.strictEqual(pickPrinter([], 'x'), '');
  assert.deepStrictEqual(['3', '0', '-2', 'abc', '250', '2.7'].map(copiesFrom), [3, 1, 1, 1, 99, 2]);
  assert.strictEqual(sentMessage({ printer: 'HP LaserJet', pages: 1, copies: 1 }), 'Sent 1 page to HP LaserJet.');
  assert.strictEqual(sentMessage({ printer: null, pages: 4, copies: 2 }), 'Sent 4 pages, 2 copies to the printer.');
});

// ---------------------------------------------------------------- drawing the chosen pages
test('only the chosen pages are drawn, in runs of pages next to each other, at 150 dpi', async () => {
  assert.strictEqual(print.cleanPages(null), null);
  assert.strictEqual(print.cleanPages([]), null);
  assert.deepStrictEqual(print.cleanPages([5, '2', 2, 0, -1, 3.9, 'x']), [2, 3, 5]);
  assert.deepStrictEqual(print.pageRuns([1, 2, 3, 5, 7, 8]), [[1, 3], [5, 1], [7, 2]]);
  const calls = [];
  const render = async (file, o) => { calls.push(o); return Array.from({ length: o.maxPages === 2000 ? 4 : o.maxPages }, (_, i) => `p${o.startPage + i}`); };
  assert.deepStrictEqual(await print.renderForPrint('x.pdf', null, render), ['p1', 'p2', 'p3', 'p4']);
  assert.deepStrictEqual(calls[0], { dpi: 150, format: 'jpeg', quality: 0.9, maxPages: 2000, startPage: 1 });
  calls.length = 0;
  assert.deepStrictEqual(await print.renderForPrint('x.pdf', [5, 1, 2, 3], render), ['p1', 'p2', 'p3', 'p5']);
  assert.deepStrictEqual(calls.map((c) => [c.startPage, c.maxPages]), [[1, 3], [5, 1]]);
  assert.match(print.printHtml(['data:a', 'data:b']), /@page\{margin:0\}.*<img src="data:a"><img src="data:b">$/);
  assert.deepStrictEqual([0, 1, 5, 120, 'x'].map(print.clampCopies), [1, 1, 5, 99, 1]);
});

// ---------------------------------------------------------------- the unsaved document goes to the printer
test('printing sends the bytes as they are now (unsaved form answers included) via a temporary file that is removed', { skip: !pdfLib && 'pdf-lib is not installed here' }, async () => {
  // the user's file on disk, as last saved: an empty form
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfplus-print-test-'));
  const userFile = path.join(dir, 'Application.pdf');
  const blank = await pdfLib.PDFDocument.create();
  const page = blank.addPage([595, 842]); blank.addPage([595, 842]); blank.addPage([595, 842]);
  blank.getForm().createTextField('name').addToPage(page, { x: 50, y: 700, width: 200, height: 20 });
  fs.writeFileSync(userFile, await blank.save());
  const before = fs.readFileSync(userFile);
  // what the editor exports for printing: the same file with an answer typed in but not saved
  const edited = await pdfLib.PDFDocument.load(before);
  edited.getForm().getTextField('name').setText('Jane Citizen');
  const bytes = await edited.save();

  printed.length = 0; printResult = [true, ''];
  let seen = null;
  const render = async (file, o) => {
    assert.ok(file.startsWith(os.tmpdir()), 'drawn from a temporary file'); assert.notStrictEqual(file, userFile);
    seen = await pdfLib.PDFDocument.load(fs.readFileSync(file));
    return Array.from({ length: o.maxPages }, (_, i) => `data:image/jpeg;base64,PAGE${o.startPage + i}`);
  };
  const r = await print.printPdfBytes(bytes, { printer: 'HP LaserJet', copies: 2, pages: [1, 3] }, render);
  assert.deepStrictEqual(r, { pages: 2, printer: 'HP LaserJet' });
  assert.strictEqual(seen.getForm().getTextField('name').getText(), 'Jane Citizen', 'the unsaved answer is printed');
  assert.ok(fs.readFileSync(userFile).equals(before), 'the user\'s file is not touched');
  assert.deepStrictEqual(tempLeft('riyeser-pdfplus-print-').filter((f) => f.endsWith('.pdf')), [], 'the temporary PDF is gone straight away');
  // the hidden window prints silently to the chosen printer
  assert.strictEqual(printed.length, 1);
  assert.strictEqual(printed[0].show, false);
  assert.deepStrictEqual(printed[0].options, { silent: true, deviceName: 'HP LaserJet', copies: 2, printBackground: true });
  assert.deepStrictEqual(printed[0].html.match(/PAGE\d+/g), ['PAGE1', 'PAGE3']);
  await new Promise((res) => setTimeout(res, 1700));
  assert.deepStrictEqual(tempLeft('riyeser-pdfplus-print-'), [], 'the print page is removed afterwards too');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('no printer chosen: Windows\' print window opens; plain-English errors, and the temporary file still goes', async () => {
  printed.length = 0; printResult = [true, ''];
  const render = async () => ['data:image/jpeg;base64,AA'];
  await print.printPdfBytes(new Uint8Array([37, 80, 68, 70]), { copies: 1 }, render);
  assert.deepStrictEqual(printed[0].options, { silent: false, deviceName: undefined, copies: 1, printBackground: true });
  printResult = [false, 'Printer is offline'];
  await assert.rejects(print.printPdfBytes(new Uint8Array([1]), { printer: 'HP' }, render), /The printer didn't take it \(Printer is offline\)\. Check it's switched on and connected, then try again\./);
  printResult = [false, 'cancelled'];
  await assert.rejects(print.printPdfBytes(new Uint8Array([1]), {}, render), /^Error: Printing cancelled\.$/);
  await assert.rejects(print.printPdfBytes(new Uint8Array([1]), {}, async () => { throw new Error('bad xref'); }), /The pages couldn't be prepared for printing \(bad xref\)\./);
  await assert.rejects(print.printPdfBytes(new Uint8Array([1]), { pages: [40] }, async () => []), /Those pages aren't in this PDF/);
  await assert.rejects(print.printPdfBytes(null, {}, render), /Open a PDF first\./);
  assert.deepStrictEqual(tempLeft('riyeser-pdfplus-print-').filter((f) => f.endsWith('.pdf')), []);
  printResult = [true, ''];
});

// ---------------------------------------------------------------- wiring
test('Print… is in the file bar and the Tools menu, off until a PDF is open, and Ctrl+P opens it', () => {
  const html = src('renderer/editor.html');
  const filebar = html.slice(html.indexOf('class="row filebar"'), html.indexOf('class="row tools"'));
  assert.match(filebar, /<button data-cmd="print" title="[^"]*\(Ctrl\+P\)" disabled>/);
  // owner, 7 Dec 2026: a Print button on the tab bar too, always in sight next to Settings
  const tabbar = html.slice(html.indexOf('id="tabbar"'), html.indexOf('class="docbars"'));
  assert.match(tabbar, /<button class="tabbtn" data-cmd="print" [^>]*disabled>.*Print<\/span><\/button>\s*<button class="tabbtn" data-cmd="settings"/);
  const tools = html.slice(html.indexOf('id="toolsmenu"'), html.indexOf('<div class="layout"'));
  const file = tools.slice(tools.indexOf('<div class="mh">File</div>'));
  assert.match(file, /<button role="menuitem" data-cmd="print" disabled>🖨 Print…/);
  const js = src('renderer/editor.js');
  assert.match(js, /import \* as Pr from '\.\/pdf-print\.mjs';/);
  assert.match(js, /\n  print: printDoc,\n/);
  assert.match(js, /if \(mod && e\.key\.toLowerCase\(\) === 'p'\) \{ e\.preventDefault\(\); commands\.print\(\); return; \}/);
  // Ctrl+P is handled before the "only in a PDF tab" keys, so it never falls through to Chromium's own printing
  assert.ok(js.indexOf("e.key.toLowerCase() === 'p'") < js.indexOf("if (tabs.view !== 'doc') return;", js.indexOf("document.addEventListener('keydown'")));
  assert.match(js, /const canPrint = \(\) => tabs\.view === 'doc' && !!st\.doc && !printBusy;/);
  assert.match(js, /function setView\(v\) \{[\s\S]*?updatePrintButtons\(\);[\s\S]*?\n\}/);
  assert.match(js, /st\.doc = doc;\n  updatePrintButtons\(\);/);
});

test('it prints what Save would write, without a password and without saving over the file', () => {
  const js = src('renderer/editor.js');
  const fn = js.slice(js.indexOf('async function printDoc()'), js.indexOf('function renderBanner()'));
  assert.match(fn, /await buildPdf\(st\.order, \{ forPrint: true \}\)/);
  assert.match(fn, /bridge\.call\('pdf:print', bytes, \{ printer, copies, pages \}\)/);
  assert.match(fn, /Pr\.parsePageRange\(\$\('#prpages'\)\.value, total\)/);
  assert.doesNotMatch(fn, /pdf:save|setDirty|st\.bytes =|st\.file =/, 'printing never saves or changes the tab');
  assert.match(js, /async function buildPdf\(orderList = st\.order, \{ forPrint = false \} = \{\}\)/);
  assert.match(js, /const protectWith = forPrint \? null : /);
  const ipc = src('pdf-ipc.js');
  assert.match(ipc, /handle\('pdf:printers', async \(\) => \{/);
  assert.match(ipc, /getPrintersAsync|listPrinters/);
  assert.match(ipc, /handle\('pdf:print', async \(bytes, opts = \{\}\) => \{[\s\S]*?printing\.printPdfBytes\([\s\S]*?convert\.renderPdfPages\(file, o\)/);
  // Documents and PDF Plus print with the same code
  const main = src('main.js');
  assert.match(main, /const \{ renderForPrint, printImages \} = require\('\.\/pdf\/print'\);/);
  assert.doesNotMatch(main, /webContents\.print\(/, 'no second copy of the print window in Documents');
});

test('PDF Plus 0.27.0 brings Print…: the installer\'s version and the package agree', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const cfg = fs.readFileSync(path.join(ROOT, 'scripts', 'builder.config.js'), 'utf8');
  const entry = cfg.slice(cfg.indexOf("  pdf: { name: 'Riyeser PDF'"), cfg.indexOf('  central: {'));
  const v = (entry.match(/version: '([\d.]+)'/) || [])[1];
  assert.strictEqual(v, pkg.version);
  assert.ok(v.localeCompare('0.27.0', undefined, { numeric: true }) >= 0);
});

test.after(() => { Module._load = realLoad; });
