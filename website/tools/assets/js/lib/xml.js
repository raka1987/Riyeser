// Tiny XML parser for well-formed OOXML parts. Works in Web Workers (no DOMParser) and Node.

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return ''; }
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
  });
}

export function escapeXml(s) {
  // Also strips characters that are illegal in XML 1.0.
  return String(s)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Parse into {name, attrs, children, text}. Namespace prefixes are kept in `name`; `local` strips them. */
export function parseXml(src) {
  const root = { name: '#root', local: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(src))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) { top.text += m[1]; }
    else if (m[2]) {
      if (stack.length > 1) stack.pop();
    } else if (m[3]) {
      const attrs = {};
      const ar = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g; let a;
      while ((a = ar.exec(m[4] || ''))) attrs[a[1]] = decodeEntities(a[3] ?? a[4]);
      const el = { name: m[3], local: m[3].replace(/^.*:/, ''), attrs, children: [], text: '' };
      top.children.push(el);
      if (!m[5]) stack.push(el);
    } else if (m[6]) {
      top.text += decodeEntities(m[6]);
    }
  }
  return root;
}

export function* walk(node, local) {
  for (const c of node.children) {
    if (!local || c.local === local) yield c;
    yield* walk(c, local);
  }
}
export const child = (node, local) => node.children.find((c) => c.local === local);
export const kids = (node, local) => node.children.filter((c) => c.local === local);
/** Concatenated text of all descendant <t> elements (shared strings / inline strings). */
export function textOf(node) {
  if (node.local === 't') return node.text;
  let s = '';
  for (const c of node.children) {
    if (c.local === 'rPh') continue; // phonetic runs are not displayed text
    s += textOf(c);
  }
  return s;
}
