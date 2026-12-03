// Riyeser Option 1 icons (Phase 5): soft grey rounded tile (#F1F3F6, border #E2E6EC) with a coloured line symbol.
// Symbols are drawn on a 24-unit grid; the tile is 64 units. Writes the SVG masters to argv[2] (default assets/icons):
//   <key>.svg (the tile, for the web), glyph/<key>.svg (the symbol alone, for inline use), small/<key>.svg (a heavier line
//   for 16-32 px: tabs and Windows' small icons) and manifest.json (product id -> icon key and files).
// Then ./make-icons.sh renders the PNGs (launchers, app tiles) and .ico files (Windows, favicons). Old art: assets/legacy/.
import { writeFileSync, mkdirSync } from 'node:fs';
const out = process.argv[2] || new URL('./assets/icons', import.meta.url).pathname; mkdirSync(out, { recursive: true });
const C = { navy: '#1e3a8a', blue: '#2563eb', green: '#059669', purple: '#7c3aed', orange: '#b45309', sky: '#0284c7', slate: '#475569', red: '#dc2626', teal: '#0f766e', indigo: '#4f46e5', cyan: '#0891b2' };
const S = {
  accounting: ['blue', '<rect x="5" y="3" width="14" height="18" rx="1.6"/><path d="M8.5 7h7M8.5 11h1.5M14 11h1.5M8.5 14.5h1.5M14 14.5h1.5M8.5 18h1.5M14 18h1.5"/>'],
  'accounting-basics': ['blue', '<path d="M19 12.5V5.5A1.5 1.5 0 0 0 17.5 4h-12A1.5 1.5 0 0 0 4 5.5v12A1.5 1.5 0 0 0 5.5 19h7"/><path d="M7.5 8.5h8M7.5 11.5h5M7.5 14.5h3M17.5 14.5v6M14.5 17.5h6"/>'],
  pos: ['green', '<path d="M3 4.5h2.6l2.2 10.5h10.4l2.3-7.8H6.7"/><circle cx="9.3" cy="19.3" r=".9"/><circle cx="16.8" cy="19.3" r=".9"/>'],
  bookings: ['purple', '<rect x="4" y="5.5" width="16" height="15" rx="1.6"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M7.5 13.8h2.8M13.7 13.8h2.8M7.5 17h2.8M13.7 17h2.8"/>'],
  payroll: ['navy', '<rect x="3.5" y="7" width="17" height="13" rx="1.6"/><path d="M6.5 4.2h11M20.5 11.5H16a1.2 1.2 0 0 0-1.2 1.2v1.6a1.2 1.2 0 0 0 1.2 1.2h4.5"/>'],
  // Riyeser Link Chat (3 Dec 2026): a chat bubble (it was a phone handset while Link also made calls)
  link: ['sky', '<path d="M20 11.5c0 4.1-3.6 7.5-8 7.5a8.6 8.6 0 0 1-3.7-.8L4 19.5l1.2-3.6A7 7 0 0 1 4 11.5C4 7.4 7.6 4 12 4s8 3.4 8 7.5z"/><path d="M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01"/>'],
  'link-office': ['sky', '<rect x="3.5" y="4.5" width="17" height="13.5" rx="1.6"/><rect x="7" y="7.5" width="10" height="3.6" rx=".6"/><path d="M7 14.5h2M11 14.5h2M15 14.5h2M6.5 18v2.5M17.5 18v2.5"/>'],
  central: ['blue', '<rect x="4" y="4" width="7" height="7" rx="1.2"/><rect x="13" y="4" width="7" height="7" rx="1.2"/><rect x="4" y="13" width="7" height="7" rx="1.2"/><rect x="13" y="13" width="7" height="7" rx="1.2"/>'],
  'as-built': ['slate', '<rect x="3.5" y="3.5" width="17" height="17" rx="1.2"/><path d="M10 3.5v17M3.5 12H10M10 14h10.5M15 3.5V8h5.5"/>'],
  documents: ['red', '<path d="M7 6.5H5.8A1.5 1.5 0 0 0 4.3 8v11.7a1.5 1.5 0 0 0 1.5 1.5h9"/><path d="M8 4.3A1.5 1.5 0 0 1 9.5 2.8h6.3l4 4v11.4a1.5 1.5 0 0 1-1.5 1.5H9.5A1.5 1.5 0 0 1 8 18.2z"/><path d="M15.5 2.8v4.3h4.3M10.8 11h5.7M10.8 14h5.7M10.8 17h3.7"/>'],
  estimate: ['teal', '<rect x="5" y="4.5" width="14" height="17" rx="1.6"/><rect x="9" y="2.6" width="6" height="3.6" rx=".8"/><path d="M8.5 10.5h7M8.5 13.5h7M8.5 16.5h7"/>'],
  pdf: ['red', '<path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h6.8l4.7 4.7v12.8a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20.5z"/><path d="M14 3v5h5"/><path d="M12.1 10.5c-1.3 2.2-3.3 4.7-2.6 6.3.6 1.4 4.6 1.3 5.4-.2.7-1.3-1.5-3.8-2.8-6.1z"/>'],
  assets: ['teal', '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>'],
  automate: ['purple', '<path d="M13.2 2.8L5.5 13.4h6l-1.2 7.8 7.9-10.8h-6z"/>'],
  compliance: ['slate', '<path d="M12 3l7.5 3v5.5c0 4.7-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.8-7.5-9.5V6z"/><path d="M8.7 12.2l2.4 2.4 4.4-4.7"/>'],
  desk: ['indigo', '<rect x="3" y="3.5" width="18" height="12.5" rx="1.2"/><path d="M12 16v4.2M8 20.5h8M12 6.4v6.6M8.7 9.7h6.6"/>'],
  draw: ['slate', '<path d="M15 4.2l3.8 3.8-9.3 9.3H5.7v-3.8z"/><path d="M13 6.2l3.8 3.8M4 21h16"/>'],
  fleet: ['teal', '<rect x="2.5" y="5" width="12" height="10" rx="1"/><path d="M14.5 8.5h3.6l3.4 3.5v3h-7zM6 15v3.2M4.4 18.2h3.2M17.5 15v3.2M15.9 18.2h3.2"/>'],
  'help-centre': ['blue', '<path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2"/><rect x="4" y="13.5" width="3.2" height="5.3" rx="1"/><rect x="16.8" y="13.5" width="3.2" height="5.3" rx="1"/><path d="M19.4 18.8v.4a2.3 2.3 0 0 1-2.3 2.3h-3.3"/>'],
  inspect: ['teal', '<path d="M15.5 9V5A1.5 1.5 0 0 0 14 3.5H5.5A1.5 1.5 0 0 0 4 5v13a1.5 1.5 0 0 0 1.5 1.5H10"/><path d="M7 7.5h5.5M7 10.5h3.5"/><circle cx="15.3" cy="15.3" r="3.6"/><path d="M18 18l3 3"/>'],
  invoices: ['blue', '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z"/><path d="M9 7.5h6M9 10.5h6M9 13.5h4"/>'],
  'my-riyeser': ['blue', '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-4 3.8-6.5 7.5-6.5s6.7 2.5 7.5 6.5z"/>'],
  reports: ['blue', '<path d="M4 3.5v17h16.5"/><rect x="7.5" y="13" width="2.6" height="4.5" rx=".4"/><rect x="12" y="9.5" width="2.6" height="8" rx=".4"/><rect x="16.5" y="6.5" width="2.6" height="11" rx=".4"/>'],
  services: ['slate', '<rect x="3.5" y="7" width="17" height="13" rx="1.6"/><path d="M9 7V4.5h6V7M3.5 12.5h17"/><rect x="10.5" y="11" width="3" height="3" rx=".4"/>'],
  sign: ['purple', '<path d="M3.5 17.5c1.6-3.4 3.3-5.4 4.4-4.4 1 .9-.7 3.4.8 3.4 1.2 0 2.3-2.6 3.4-2.6"/><path d="M13 13.2l6.4-8 2 1.6-6.4 8-2.4.8z"/><path d="M3.5 21h16"/>'],
  team: ['green', '<circle cx="8.5" cy="8.3" r="3.2"/><circle cx="16" cy="8.3" r="3.2"/><path d="M2.8 20c.4-3.3 2.8-5.4 5.7-5.4s5.3 2.1 5.7 5.4zM14.6 14.7c.4-.1.9-.1 1.4-.1 2.9 0 5.3 2.1 5.7 5.4h-5.1"/>'],
  vault: ['slate', '<rect x="3.5" y="3.5" width="17" height="17" rx="1.6"/><circle cx="12" cy="12" r="4.4"/><path d="M12 9.6v4.8M9.6 12h4.8"/>'],
  'tool-calc': ['blue', '<rect x="4" y="4" width="16" height="16" rx="1.6"/><path d="M4 12h16M12 4v16M8 6.4v3.2M6.4 8h3.2M14.4 8h3.2M6.4 15h3.2M6.4 17h3.2M14.4 15h3.2M14.4 17h3.2"/>'],
  'tool-convert': ['teal', '<path d="M4 8h15.5M15.5 4l4 4-4 4M20 16H4.5M8.5 12l-4 4 4 4"/>'],
  'tool-forms': ['purple', '<rect x="5" y="3" width="14" height="18" rx="1.6"/><rect x="8" y="7.4" width="2.6" height="2.6" rx=".4"/><rect x="8" y="13" width="2.6" height="2.6" rx=".4"/><path d="M13 8.7h3.4M13 14.3h3.4"/>'],
  'tool-image': ['purple', '<rect x="3.5" y="4.5" width="17" height="15" rx="1.2"/><circle cx="8.5" cy="9" r="1.7"/><path d="M3.5 17l5-5 4 4 3-3 5 5"/>'],
  'tool-notes': ['orange', '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5V16l-5 5H6.5A1.5 1.5 0 0 1 5 19.5z"/><path d="M14 21v-5h5M8 7.5h8M8 10.5h8M8 13.5h5"/>'],
  'tool-qr': ['slate', '<rect x="4" y="4" width="6.2" height="6.2" rx=".9"/><rect x="13.8" y="4" width="6.2" height="6.2" rx=".9"/><rect x="4" y="13.8" width="6.2" height="6.2" rx=".9"/><path d="M13.8 13.8h2.6v2.6h-2.6zM20 13.8v2.6M18.8 20H20v-1.2M13.8 20h2.6"/>'],
  'tool-scan': ['cyan', '<path d="M4 8.5V5.5A1.5 1.5 0 0 1 5.5 4h3M15.5 4h3A1.5 1.5 0 0 1 20 5.5v3M20 15.5v3a1.5 1.5 0 0 1-1.5 1.5h-3M8.5 20h-3A1.5 1.5 0 0 1 4 18.5v-3M7.5 12h9M8 8.8h8M8 15.2h5.5"/>'],
  'tool-tasks': ['green', '<rect x="4" y="4" width="16" height="16" rx="1.6"/><path d="M7.2 9.2l1.5 1.5 2.6-2.8M7.2 15.2l1.5 1.5 2.6-2.8M13.8 9.6h3.6M13.8 15.6h3.6"/>'],
  // Free PDF viewer (browser tool): a page with an eye, so it isn't mistaken for PDF Plus (sign and edit).
  'tool-pdf': ['red', '<path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h6.8l4.7 4.7v4.3"/><path d="M14 3v5h5M6 4.5v16A1.5 1.5 0 0 0 7.5 22H10"/><path d="M11.5 18c1.2-2.2 3-3.4 5-3.4s3.8 1.2 5 3.4c-1.2 2.2-3 3.4-5 3.4s-3.8-1.2-5-3.4z"/><circle cx="16.5" cy="18" r="1.2"/>'],
  'tool-templates': ['purple', '<rect x="3.5" y="4" width="17" height="16" rx="1.2"/><path d="M3.5 8.5h17M10 8.5V20M13 12h4.5M13 15h4.5M13 18h3"/>'],
  'tool-transfer': ['cyan', '<rect x="3.5" y="3.8" width="6" height="5.2" rx=".6"/><rect x="14.5" y="15" width="6" height="5.2" rx=".6"/><path d="M11.5 6.4h7v4M16.5 8.4l2 2 2-2M12.5 17.6h-7v-4M7.5 15.6l-2-2-2 2"/>'],
  'col-business-tools': ['blue', '<rect x="3.5" y="7.5" width="17" height="12.5" rx="1.6"/><path d="M9 7.5V5h6v2.5M3.5 12.5h17"/>'],
  'col-free-tools': ['green', '<rect x="3.5" y="8.5" width="17" height="4" rx=".6"/><path d="M5 12.5v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7M12 8.5v12M12 8.5C10.8 6 8.4 4.5 7.3 5.6c-1.3 1.3.6 2.9 4.7 2.9 4.1 0 6-1.6 4.7-2.9-1.1-1.1-3.5.4-4.7 2.9z"/>'],
  'col-pro-tools': ['purple', '<rect x="4" y="4" width="16" height="16" rx="1.6"/><path d="M12 7.2l1.5 3.1 3.4.5-2.5 2.4.6 3.4-3-1.6-3 1.6.6-3.4-2.5-2.4 3.4-.5z"/>'],
  'control-centre': ['blue', '<path d="M4 7h16M4 12h16M4 17h16M9 5v4M15 10v4M8 15v4"/>'],
  hq: ['blue', '<path d="M5 20.5V4.5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v16M14 9.5h4a1 1 0 0 1 1 1v10M3.5 20.5h17M8 7.5h3M8 10.5h3M8 13.5h3"/>'],
};
// Aliases: old icon keys the website and apps already use. Map product ids to icon keys, not page titles.
// Product ids (catalogue.mjs, build.mjs, licence modules) to icon keys. Confirmed: As Built's id is "services" (its icon is
// as-built; "services" is the briefcase for Services pages); Riyeser Link and Team are the same app (link; team is the
// people/team chat mark); Desk is the Pro Tools program, Desk Assistant is the old name of Documents (documents).
const PRODUCT_ICON = { 'pdf-viewer': 'tool-pdf', qr: 'tool-qr', convert: 'tool-convert', calc: 'tool-calc', notes: 'tool-notes', tasks: 'tool-tasks', scan: 'tool-scan', templates: 'tool-templates',
  image: 'tool-image', transfer: 'tool-transfer', forms: 'tool-forms', invoices: 'invoices', 'accounting-basics': 'accounting-basics', basic: 'accounting-basics', pdf: 'pdf',
  documents: 'documents', 'desk-assistant': 'documents', estimate: 'estimate', inspect: 'inspect', assets: 'assets', sign: 'sign', vault: 'vault', reports: 'reports', fleet: 'fleet',
  compliance: 'compliance', desk: 'desk', draw: 'draw', automate: 'automate', accounting: 'accounting', plus: 'accounting', payroll: 'payroll', pos: 'pos', bookings: 'bookings',
  link: 'link', calls: 'link', team: 'link', 'link-office': 'link-office', central: 'central', services: 'as-built', as_built: 'as-built', asbuilt: 'as-built',
  'control-centre': 'control-centre', hq: 'hq', 'my-riyeser': 'my-riyeser', help: 'help-centre', free: 'col-free-tools', pro: 'col-pro-tools', business: 'col-business-tools' };
for (const m of ['assets', 'desk', 'sign', 'inspect', 'vault', 'reports', 'fleet', 'compliance', 'automate', 'draw']) PRODUCT_ICON[`pro_${m}`] = m;
const tile = (color, body, { tileFill = '#F1F3F6', border = '#E2E6EC', sw = 1.7, at = 14, k = 1.5 } = {}) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">`
  + `<rect x="1" y="1" width="62" height="62" rx="14" fill="${tileFill}" stroke="${border}" stroke-width="1.5"/>`
  + `<g transform="translate(${at} ${at}) scale(${k})" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>\n`;
const glyph = (color, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="${color}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>\n`;
mkdirSync(`${out}/glyph`, { recursive: true }); mkdirSync(`${out}/small`, { recursive: true });
const manifest = { schema: 1, style: 'Option 1: soft grey tile #F1F3F6, border #E2E6EC, coloured 24-grid line symbol', tile: '#F1F3F6', border: '#E2E6EC', icons: {}, products: PRODUCT_ICON };
for (const [k, [c, body]] of Object.entries(S)) {
  writeFileSync(`${out}/${k}.svg`, tile(C[c], body));
  writeFileSync(`${out}/glyph/${k}.svg`, glyph(C[c], body));
  writeFileSync(`${out}/small/${k}.svg`, tile(C[c], body, { sw: 2.1, at: 7.6, k: 2.03 }));   // tabs: a bigger symbol, less tile
  manifest.icons[k] = { color: C[c], svg: `assets/icons/${k}.svg`, glyph: `assets/icons/glyph/${k}.svg`, png: `assets/apps/${k}.png`, ico: `assets/tabs/${k}.ico` };
}
for (const [p, k] of Object.entries(PRODUCT_ICON)) if (!S[k]) throw new Error(`product ${p}: no icon ${k}`);
writeFileSync(`${out}/manifest.json`, `${JSON.stringify(manifest, null, 1)}\n`);
console.log(Object.keys(S).length, 'icons');
