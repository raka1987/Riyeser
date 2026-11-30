// Safe placeholder substitution for Riyeser Templates. Pure (unit-tested in Node).
// Placeholders are {{key}}. Values are inserted as plain text — never evaluated or parsed as markup;
// each output writer (HTML preview, DOCX, PDF) escapes text for its own format.

const PH = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi;

export function formatDate(iso, locale = 'en') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return iso || '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

/**
 * @param {object} tpl template definition
 * @param {Record<string,string>} values user values
 * @param {{blank?:boolean, locale?:string}} opts blank: produce the original blank template
 * @returns {{blocks:object[], missing:string[]}}
 */
export function fill(tpl, values = {}, { blank = false, locale = 'en' } = {}) {
  const fields = Object.fromEntries(tpl.fields.map((f) => [f.key, f]));
  const missing = [];
  const val = (key) => {
    const f = fields[key];
    if (!f) return '';
    const raw = blank ? '' : String(values[key] ?? '').trim();
    if (!raw) { if (f.required && !blank) missing.push(f.label); return `[${f.label}]`; }
    return f.type === 'date' ? formatDate(raw, locale) : raw;
  };
  // One pass with a callback: substituted text is never re-scanned, so values containing {{x}} stay literal.
  const sub = (s) => String(s ?? '').replace(PH, (_, k) => val(k));
  const lines = (key) => (blank ? [] : String(values[key] ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean));

  const blocks = [];
  for (const b of tpl.blocks) {
    if (b.type === 'list') {
      const ls = lines(b.field);
      if (ls.length) ls.forEach((t) => blocks.push({ type: 'li', text: t }));
      else blocks.push({ type: 'li', text: blank ? '' : '—' }, ...(blank ? [{ type: 'li', text: '' }, { type: 'li', text: '' }] : []));
    } else if (b.type === 'rows') {
      const cols = fields[b.field]?.columns || ['Item'];
      const rows = lines(b.field).map((l) => { const c = l.split('|').map((x) => x.trim()); return cols.map((_, i) => c[i] ?? ''); });
      while (rows.length < (blank ? 5 : 1)) rows.push(cols.map(() => ''));
      blocks.push({ type: 'table', rows: [cols, ...rows] });
    } else if (b.type === 'attendance') {
      const names = lines(b.field);
      const rows = names.map((n) => [n, '']);
      while (rows.length < Math.max(8, names.length)) rows.push(['', '']);
      blocks.push({ type: 'table', rows: [['Name', 'Signature'], ...rows] });
    } else if (b.type === 'table') {
      blocks.push({ type: 'table', rows: b.rows.map((r) => r.map(sub)) });
    } else {
      blocks.push({ ...b, text: sub(b.text) });
    }
  }
  return { blocks, missing: [...new Set(missing)] };
}

/** Text search across title/description/category. */
export function search(templates, q, category = 'All') {
  const terms = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  return templates.filter((t) => (category === 'All' || t.category === category) &&
    terms.every((term) => `${t.title} ${t.description} ${t.category}`.toLowerCase().includes(term)));
}
