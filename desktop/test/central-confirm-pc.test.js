'use strict';
// Owner, 7 Dec 2026: on a PC not linked to a business yet, the first Riyeser account that signs in claimed it (and its
// books), so setting up a customer's PC with your own account linked it to your own business. Central now asks
// "Whose PC is this?" first, and links nothing until "Yes, link this PC to <business>".
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

test('Central asks first: its sign-in uses askFirst', () => {
  assert.match(src('central-main.js'), /on\.afterSignIn\(\{ askFirst: true \}\)/);
});

// ---------- the screen: company.js in a pretend Central page ----------
function page({ company = null } = {}) {
  const calls = []; const clicks = []; const els = {};
  const el = () => ({ hidden: true, innerHTML: '', textContent: '', value: '', dataset: {}, style: {}, classList: { contains: () => false, toggle() {}, add() {}, remove() {} },
    focus() {}, setAttribute() {}, removeAttribute() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], closest: () => null });
  const state = { company, signedIn: 'rose@alamode.example', onlineReady: true, skipped: false };
  const answers = {
    'company:get': () => JSON.parse(JSON.stringify(state)),
    'company:afterSignIn': () => ({ status: 'confirm', business: { workspace_id: 'w5', name: 'Alamode', role: 'owner', company_code: 'RIY-ALAM-01' }, email: 'rose@alamode.example' }),
    'company:link': (ws) => ({ status: 'linked', company: { name: ws === 'w5' ? 'Alamode' : 'Other', company_code: '' }, firstName: 'Rose' }),
  };
  const bridge = { call: async (c, ...a) => { calls.push([c, ...a]); return answers[c] ? answers[c](...a) : null; }, on() {} };
  const document = { addEventListener: (t, fn) => { if (t === 'click') clicks.push(fn); }, querySelector: () => null, querySelectorAll: () => [], body: { classList: { contains: () => false } } };
  const window = { addEventListener() {}, RiyeserDemo: { startHtml: () => '', TEXT: {} }, RiyeserCentralDemo: { askConfirm: async () => true } };
  const ctx = { $: (q) => (els[q] = els[q] || el()), esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    bridge, toast: (m) => calls.push(['toast', m]), safe: async (fn) => { try { return await fn(); } catch (e) { calls.push(['error', e.message]); } },
    setView() {}, renderNav() {}, afterChange() {}, field: () => '', document, window,
    localStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0, clearInterval() {}, setTimeout: (f) => f && 0, console, FormData: class {} };
  vm.createContext(ctx);
  vm.runInContext(`${src('renderer/company.js')}\n;this.__CO = CO; this.__find = findBusiness; this.__pick = showPick;`, ctx);
  const click = async (w, data = {}) => {
    const b = { dataset: { w, ...data }, disabled: false };
    const target = { closest: (sel) => (sel === '[data-w]' ? b : null), matches: () => false };
    for (const fn of clicks) { try { fn({ target, preventDefault() {}, stopPropagation() {} }); } catch { /* other listeners in the pretend page */ } }
    await new Promise((r) => setTimeout(r, 20));
  };
  return { ctx, calls, html: () => (els['#wizard'] || {}).innerHTML || '', click, CO: ctx.__CO };
}

test('the screen: "Whose PC is this?" names the business and the email, and nothing is linked yet', async () => {
  const p = page(); await new Promise((r) => setTimeout(r, 20));
  await p.ctx.__find();
  const h = p.html();
  assert.match(h, /Whose PC is this\?/);
  assert.match(h, /belong to <b>Alamode<\/b>, and <b>rose@alamode\.example<\/b> becomes its administrator/);
  assert.match(h, /customer's own Riyeser account/);
  assert.match(h, /data-w="pc-yes" data-ws="w5">Yes, link this PC to Alamode</);
  assert.match(h, /data-w="pc-no">No, sign in with a different account</);
  assert.ok(!p.calls.some(([c]) => c === 'company:link'));
});

test('the screen: No signs out and links nothing; Yes links this PC to that business', async () => {
  const p = page(); await new Promise((r) => setTimeout(r, 20));
  await p.ctx.__find(); await p.click('pc-no');
  assert.ok(p.calls.some(([c]) => c === 'company:signOut'));
  assert.ok(!p.calls.some(([c]) => c === 'company:link'));
  assert.ok(p.calls.some(([c, m]) => c === 'toast' && /Nothing was linked/.test(m)));
  await p.ctx.__find(); await p.click('pc-yes', { ws: 'w5' });
  assert.deepEqual(p.calls.filter(([c]) => c === 'company:link'), [['company:link', 'w5']]);
});

test('the screen: choosing one of several businesses on an unlinked PC asks first too', async () => {
  const p = page(); await new Promise((r) => setTimeout(r, 20));
  p.CO.list = [{ workspace_id: 'w5', name: 'Alamode', role: 'owner' }, { workspace_id: 'w6', name: 'Arknet Fiji', role: 'member' }];
  p.ctx.__pick(); await p.click('pick', { ws: 'w6' });
  assert.match(p.html(), /Whose PC is this\?[\s\S]*Arknet Fiji[\s\S]*one of its users/);
  assert.ok(!p.calls.some(([c]) => c === 'company:link'));
});

test('Central: "Set up later" says it is the way to set a PC up for a customer; Sign out says it unlinks the PC', () => {
  const ui = src('renderer/demo-ui.js'); const co = src('renderer/company.js');
  assert.match(ui, /laterTitle: 'Setting up for a customer\? Install now, they sign in later'/);
  assert.match(ui, /Setting this PC up for someone else\? Use their account\./);
  assert.match(co, /Unlink this PC from \$\{/);
  assert.match(co, /title: `Unlink this PC from \$\{c\.name \|\| 'your business'\}\?`/);
});
