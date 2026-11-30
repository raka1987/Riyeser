import { mountShell, $, $$, recentTools, BASE } from './assets/js/shell.js';
import { TOOLS, CATEGORIES, iconSvg, toolBySlug, HOSTED_TOOLS, appIcon } from './assets/js/tools-registry.js';
if (!HOSTED_TOOLS) document.getElementById('signup-pill').textContent = 'No sign-up needed';
import { esc } from './assets/js/lib/sanitize.js';

mountShell({ title: 'Free Tools' });
const KEYWORDS = { qr: 'qr code menu wifi vcard business card barcode', convert: 'convert xlsx csv excel json heic jpg png webp image spreadsheet', transfer: 'send share large file video upload link password', forms: 'survey feedback registration form questionnaire responses', calc: 'gst vat tax margin markup discount loan percentage calculator', notes: 'notes minutes notebook checklist write', tasks: 'todo task deadline reminder planner checklist', scan: 'scan scanner camera document pdf ocr receipt', templates: 'template letter offer minutes agenda memo incident safety risk leave', image: 'image photo resize crop compress rotate batch' };
const S = { q: new URLSearchParams(location.search).get('q') || '', cat: 'All' };
$('#q').value = S.q;
$('#cats').innerHTML = CATEGORIES.map((c) => `<button type="button" data-c="${c}" aria-pressed="${c === 'All'}">${c}</button>`).join('');
$('#cats').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (!b) return; S.cat = b.dataset.c; $$('#cats button').forEach((x) => x.setAttribute('aria-pressed', x === b)); render(); });
$('#q').addEventListener('input', (e) => { S.q = e.target.value; render(); });
function render() {
  const terms = S.q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = TOOLS.filter((t) => (S.cat === 'All' || t.category === S.cat) && terms.every((w) => `${t.name} ${t.sub} ${t.desc} ${KEYWORDS[t.slug]}`.toLowerCase().includes(w)));
  $('#count').textContent = `${list.length} tool${list.length === 1 ? '' : 's'} shown`;
  $('#cards').innerHTML = list.length ? list.map((t) => `<a class="card" href="${BASE}${t.slug}/"><span class="card-ico" style="background:none">${t.hosted ? iconSvg(t.icon, 24) : appIcon(t.slug, BASE, 44)}</span><h3>${esc(t.name)}</h3><p>${esc(t.desc)}</p>${t.hosted ? '<span class="small muted">Free account required</span>' : ''}<span class="open">Open tool →</span></a>`).join('')
    : '<div class="empty" style="grid-column:1/-1"><h3>No tools match</h3><p>Try a different word.</p></div>';
}
const recent = recentTools();
if (recent.length) { $('#recent-wrap').hidden = false; $('#recent').innerHTML = recent.map((s) => { const t = toolBySlug(s); return `<a class="btn sm" href="${BASE}${s}/">${iconSvg(t.icon, 16)} ${esc(t.name)}</a>`; }).join(''); }
render();
