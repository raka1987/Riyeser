// Riyeser PDF Plus: Print… The parts of the print window that don't need the editor, so the tests can run them.

/**
 * Read the "Pages" box: "" or "all" means every page (null); "1-3, 5" means pages 1, 2, 3 and 5.
 * total is the number of pages in the PDF as shown. Returns sorted page numbers (from 1), or throws a plain-English error.
 */
export function parsePageRange(text, total) {
  const s = String(text ?? '').trim().toLowerCase();
  if (!s || s === 'all') return null;
  const max = Math.max(0, Math.floor(Number(total) || 0));
  const pages = new Set();
  for (const raw of s.split(/[,;]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const m = part.match(/^(\d+)\s*(?:[-–—]|to)\s*(\d+)$/) || part.match(/^(\d+)$/);
    if (!m) throw new Error(`“${raw.trim()}” isn't a page number. Type pages like 1-3, 5.`);
    let a = Number(m[1]); let b = Number(m[2] ?? m[1]);
    if (a > b) [a, b] = [b, a];
    if (a < 1) throw new Error('Page numbers start at 1.');
    if (b > max) throw new Error(max === 1 ? 'This PDF has only 1 page.' : `This PDF has only ${max} pages.`);
    for (let p = a; p <= b; p++) pages.add(p);
  }
  if (!pages.size) return null;
  return [...pages].sort((x, y) => x - y);
}

/** The printer picked first: the one used last time if it's still there, else Windows' default, else the first one. */
export function pickPrinter(printers, last) {
  const list = printers || [];
  return (list.find((p) => p.name === last) || list.find((p) => p.isDefault) || list[0] || {}).name || '';
}

/** Copies from the box: a whole number from 1 to 99. */
export const copiesFrom = (v) => Math.max(1, Math.min(99, Math.floor(Number(v)) || 1));

/** What to say once it's sent. */
export function sentMessage({ printer, pages, copies }) {
  const what = pages === 1 ? '1 page' : `${pages} pages`;
  const times = copies > 1 ? `, ${copies} copies` : '';
  return printer ? `Sent ${what}${times} to ${printer}.` : `Sent ${what}${times} to the printer.`;
}
