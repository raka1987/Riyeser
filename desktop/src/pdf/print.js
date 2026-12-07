// Printing PDFs, shared by Riyeser Documents (Print in the library) and Riyeser PDF Plus (Print… in the editor).
// Each page is drawn as a picture at 150 dpi in a hidden window, and those pictures go to the printer, so what prints
// looks exactly like the page on screen (filled-in forms, signatures and stamps included).
// The parts that don't need Electron (pages, runs, the print page) are plain functions so the tests can check them.
const fs = require('fs');
const os = require('os');
const path = require('path');

/** Page numbers to print: sorted, no repeats, whole numbers from 1 up. null or an empty list means every page. */
function cleanPages(pages) {
  if (!Array.isArray(pages)) return null;
  const out = [...new Set(pages.map((n) => Math.floor(Number(n))).filter((n) => Number.isFinite(n) && n >= 1 && n <= 100000))].sort((a, b) => a - b);
  return out.length ? out : null;
}

/** Group page numbers into runs of pages next to each other: [1,2,3,5] -> [[1,3],[5,1]] (first page, how many). */
function pageRuns(pages) {
  const runs = [];
  for (const p of pages) {
    const last = runs[runs.length - 1];
    if (last && p === last[0] + last[1]) last[1] += 1; else runs.push([p, 1]);
  }
  return runs;
}

/** The page sent to the printer: one picture per sheet, no margins of its own (the printer's are enough). */
function printHtml(images) {
  return `<!doctype html><meta charset="utf-8"><style>@page{margin:0}body{margin:0}img{display:block;width:100%;page-break-after:always}img:last-child{page-break-after:auto}</style>${images.map((p) => `<img src="${p}">`).join('')}`;
}

const clampCopies = (n) => Math.max(1, Math.min(99, Math.floor(+n) || 1));

/**
 * Draw a PDF's pages as pictures for printing. render(file, { maxPages, startPage, dpi, format, quality }) draws them
 * (the hidden helper window's window.renderPdf). pages: null for all, else page numbers from 1.
 */
async function renderForPrint(file, pages, render, { maxPages = 2000 } = {}) {
  const opts = { dpi: 150, format: 'jpeg', quality: 0.9 };
  const list = cleanPages(pages);
  if (!list) return render(file, { ...opts, maxPages, startPage: 1 });
  const out = [];
  for (const [startPage, count] of pageRuns(list)) out.push(...await render(file, { ...opts, maxPages: count, startPage }));
  return out;
}

/** Send page pictures to a printer from a hidden window. No printer name: Windows' print window opens instead. */
async function printImages(images, { printer = '', copies = 1, tag = 'print' } = {}) {
  if (!images || !images.length) throw new Error('There are no pages to print.');
  const { BrowserWindow } = require('electron');
  const tmp = path.join(os.tmpdir(), `riyeser-${tag}-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(tmp, printHtml(images));
  const w = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  try {
    await w.loadFile(tmp);
    await new Promise((resolve, reject) => w.webContents.print({ silent: !!printer, deviceName: printer || undefined, copies: clampCopies(copies), printBackground: true },
      (ok, reason) => (ok ? resolve() : reject(new Error(reason === 'cancelled' ? 'Printing cancelled.' : `The printer didn't take it (${reason || 'no reason given'}). Check it's switched on and connected, then try again.`)))));
  } finally {
    // give the print spooler a moment before the window and its page go
    setTimeout(() => { try { w.destroy(); } catch { /* gone */ } fs.rmSync(tmp, { force: true }); }, 1500);
  }
}

/** The printers on this PC, for a picker: { name, label, isDefault }. */
async function listPrinters(webContents) {
  if (!webContents) return [];
  return (await webContents.getPrintersAsync()).map((p) => ({ name: p.name, label: p.displayName || p.name, isDefault: !!p.isDefault }));
}

/**
 * PDF Plus: print the editor's current document (bytes exported the way Save does, edits included) without touching
 * the user's file. The bytes go to a temporary file only while the pages are drawn, and it is always removed.
 */
async function printPdfBytes(bytes, { printer = '', copies = 1, pages = null } = {}, render) {
  if (!bytes || !bytes.length) throw new Error('Open a PDF first.');
  const tmp = path.join(os.tmpdir(), `riyeser-pdfplus-print-${process.pid}-${Date.now()}.pdf`);
  fs.writeFileSync(tmp, Buffer.from(bytes));
  let images;
  try { images = await renderForPrint(tmp, pages, render); }
  catch (e) { throw new Error(`The pages couldn't be prepared for printing (${e.message}).`); }
  finally { fs.rmSync(tmp, { force: true }); }
  if (!images.length) throw new Error('Those pages aren\'t in this PDF. Check the page numbers and try again.');
  await printImages(images, { printer, copies, tag: 'pdfplus-print' });
  return { pages: images.length, printer: printer || null };
}

module.exports = { cleanPages, pageRuns, printHtml, clampCopies, renderForPrint, printImages, listPrinters, printPdfBytes };
