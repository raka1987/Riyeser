// Writes the shared design tokens (tokens.json) for each kind of app, and checks their contrast (WCAG 2: 4.5:1 for text).
//   assets/tokens.css                  --r-<name> (light) and --r-dark-<name>; apps map their own variables to these
//   ../desktop/src/renderer/tokens.css the same, for Riyeser Central, Link, Documents and PDF (Electron)
//   tools/assets/css/tokens.css        the same, the Free Tools' own copy (they stay independent of the main site)
//   tokens.py                          TOKENS = {'light': {...}, 'dark': {...}} for the Python programs (copy into each app)
// node website/tokens.mjs [--check]   (--check: only the contrast check; exits 1 if a pair fails)
import { readFileSync, writeFileSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname;
const T = JSON.parse(readFileSync(`${here}tokens.json`, 'utf8'));
const lum = (hex) => { const c = hex.replace('#', '').match(/../g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
let bad = 0;
for (const mode of ['light', 'dark']) for (const [f, b] of T.contrast) {
  const r = ratio(T[mode][f], T[mode][b]); const ok = r >= 4.5;
  if (!ok) bad++; if (!ok || process.argv.includes('--verbose')) console.log(`${ok ? 'ok  ' : 'FAIL'} ${mode} ${f} on ${b}: ${r.toFixed(2)}:1`);
}
if (bad) { console.log(`${bad} token pair(s) below 4.5:1`); process.exit(1); }
if (process.argv.includes('--check')) { console.log('TOKEN CONTRAST OK'); process.exit(0); }
const vars = (o, pre) => Object.entries(o).map(([k, v]) => `  --${pre}${k}: ${v};`).join('\n');
const css = `/* Riyeser shared design tokens (Phase 5). Made by website/tokens.mjs from website/tokens.json: don't edit by hand. */
:root {
${vars(T.light, 'r-')}
${vars(T.dark, 'r-dark-')}
${vars(T.size, 'r-')}
${vars(Object.fromEntries(Object.entries(T.font).map(([k, v]) => [`font-${k}`, v])), 'r-')}
${vars(Object.fromEntries(Object.entries(T.shadow).map(([k, v]) => [`shadow-${k}`, v])), 'r-')}
}
`;
writeFileSync(`${here}assets/tokens.css`, css);
writeFileSync(`${here}../desktop/src/renderer/tokens.css`, css);
writeFileSync(`${here}tools/assets/css/tokens.css`, css);   // the Free Tools stay independent: their own copy
writeFileSync(`${here}tokens.py`, `# Riyeser shared design tokens (Phase 5). Made by website/tokens.mjs from website/tokens.json: don't edit by hand.\n# The Python programs copy this file and read colours from it (their own framework; no website CSS).\nTOKENS = ${JSON.stringify({ light: T.light, dark: T.dark, size: T.size }, null, 1).replace(/true/g, 'True').replace(/false/g, 'False')}\n`);
console.log('tokens written; contrast OK');
