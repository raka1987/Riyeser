// Allow-list HTML sanitiser for rich text (Notes). Parses in an inert document so nothing executes.

const ALLOWED = {
  P: [], DIV: [], BR: [], B: [], STRONG: [], I: [], EM: [], U: [], S: [], STRIKE: [], H1: [], H2: [], H3: [],
  UL: [], OL: [], LI: ['data-checked'], BLOCKQUOTE: [], PRE: [], CODE: [], A: ['href'], SPAN: [], HR: [],
};
const DROP_WITH_CONTENT = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE', 'NOSCRIPT', 'SVG', 'MATH', 'FORM', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'LINK', 'META', 'BASE', 'TITLE', 'HEAD']);

export function safeHref(href) {
  const h = String(href || '').trim();
  try {
    const u = new URL(h, 'https://invalid.example/');
    if (['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol) && !h.startsWith('//')) return u.origin === 'https://invalid.example' ? null : u.href;
  } catch { /* ignore */ }
  return null;
}

/** @returns {string} sanitised HTML */
export function sanitizeHtml(html, { maxLength = 2_000_000 } = {}) {
  if (typeof html !== 'string') return '';
  if (html.length > maxLength) html = html.slice(0, maxLength);
  // <template> content lives in an inert document: no scripts run, no images load, no handlers compile.
  const tpl = document.createElement('template'); tpl.innerHTML = html;
  const doc = { body: tpl.content };
  const out = document.implementation.createHTMLDocument('');
  const walk = (src, dst) => {
    for (const node of [...src.childNodes]) {
      if (node.nodeType === 3) { dst.appendChild(out.createTextNode(node.nodeValue)); continue; }
      if (node.nodeType !== 1) continue;
      const tag = node.tagName.toUpperCase();
      if (DROP_WITH_CONTENT.has(tag)) continue;
      if (!(tag in ALLOWED)) { walk(node, dst); continue; } // unwrap unknown elements, keep text
      const el = out.createElement(tag);
      for (const attr of ALLOWED[tag]) {
        const v = node.getAttribute(attr);
        if (v == null) continue;
        if (attr === 'href') { const safe = safeHref(v); if (safe) { el.setAttribute('href', safe); el.setAttribute('rel', 'noopener noreferrer nofollow'); el.setAttribute('target', '_blank'); } }
        else if (attr === 'data-checked') el.setAttribute(attr, v === 'true' ? 'true' : 'false');
      }
      walk(node, el);
      dst.appendChild(el);
    }
  };
  walk(doc.body, out.body);
  return out.body.innerHTML;
}

/** Convert sanitised note HTML to Markdown. */
export function htmlToMarkdown(html) {
  const doc = new DOMParser().parseFromString(`<body>${sanitizeHtml(html)}`, 'text/html');
  const inline = (n) => [...n.childNodes].map((c) => {
    if (c.nodeType === 3) return c.nodeValue.replace(/([*_`[\]\\])/g, '\\$1');
    if (c.nodeType !== 1) return '';
    const t = c.tagName; const inner = inline(c);
    if (t === 'B' || t === 'STRONG') return inner.trim() ? `**${inner}**` : inner;
    if (t === 'I' || t === 'EM') return inner.trim() ? `*${inner}*` : inner;
    if (t === 'S' || t === 'STRIKE') return `~~${inner}~~`;
    if (t === 'CODE') return '`' + c.textContent + '`';
    if (t === 'A') return c.getAttribute('href') ? `[${inner}](${c.getAttribute('href')})` : inner;
    if (t === 'BR') return '  \n';
    return inner;
  }).join('');
  const block = (n) => [...n.childNodes].map((c) => {
    if (c.nodeType === 3) return c.nodeValue.trim() ? c.nodeValue.trim() + '\n\n' : '';
    if (c.nodeType !== 1) return '';
    const t = c.tagName;
    if (t === 'H1') return `# ${inline(c)}\n\n`;
    if (t === 'H2') return `## ${inline(c)}\n\n`;
    if (t === 'H3') return `### ${inline(c)}\n\n`;
    if (t === 'UL' || t === 'OL') return [...c.children].map((li, i) => {
      const chk = li.getAttribute('data-checked');
      const mark = chk != null ? `- [${chk === 'true' ? 'x' : ' '}] ` : t === 'OL' ? `${i + 1}. ` : '- ';
      return mark + inline(li).trim();
    }).join('\n') + '\n\n';
    if (t === 'BLOCKQUOTE') return inline(c).split('\n').map((l) => '> ' + l).join('\n') + '\n\n';
    if (t === 'PRE') return '```\n' + c.textContent + '\n```\n\n';
    if (t === 'HR') return '---\n\n';
    if (t === 'P' || t === 'DIV') { const s = inline(c).trim(); return s ? s + '\n\n' : ''; }
    return inline(c);
  }).join('');
  return block(doc.body).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function htmlToText(html) {
  const doc = new DOMParser().parseFromString(`<body>${sanitizeHtml(html)}`, 'text/html');
  doc.querySelectorAll('li[data-checked]').forEach((li) => li.prepend(li.getAttribute('data-checked') === 'true' ? '[x] ' : '[ ] '));
  doc.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  doc.querySelectorAll('p,div,h1,h2,h3,li,blockquote,pre').forEach((b) => b.append('\n'));
  return doc.body.textContent.replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** Escape text for safe insertion into HTML. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
