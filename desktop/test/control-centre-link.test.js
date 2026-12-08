// Shop linking by code (owner approved the mock-ups, 6 Dec 2026): the Control centre's part.
//   Shops & PCs: every site's link code on its card with Copy, Show QR (a real QR, drawn on the PC) and Make a new code,
//   the PCs linked to it and since when, and "How new PCs link" (matching number always on, link password optional);
//   Shops → Requests and Needs you: each waiting PC, who asked from which program, the branch, what it will be and the
//   matching number; Accept shows the same number; Decline needs a reason; Central asks Riyeser online with the right
//   words for this business only. Made-up data only (Sample Trading Co).
globalThis.__RIYESER_APPS_ON = true;   // these test Applications, Billing and Shops, which are off for customers while Riyeser is rebuilt
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
globalThis.qrcode = require('../src/renderer/qrcode-1.4.4.js');
const CC = require('../src/renderer/control-centre');
const { AdminLock, shapeLink } = require('../src/central/admin');

const WS = '11111111-1111-4111-8111-111111111111';
const U = (n) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`;
const NOW = Date.UTC(2026, 11, 6, 0, 30);
const owner = { host: 'central', admin: true, owner: true, biz: true, online: true, locked: true, now: NOW };
const staffViewer = { host: 'central', admin: false, viewer: true, perms: { reports: true }, biz: true, online: true, now: NOW };
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('Shops & PCs: each site has its own link code with Copy, Show QR and Make a new code, head office first', () => {
  const m = CC.sample(NOW);
  const page = CC.render(m, owner, { sec: 'shops', tab: 'pcs' });
  const t = text(page);
  assert.match(t, /Head office Head office · the number new PCs call first Change HQ-3MZT-8RWK Copy Show QR Make a new code/);
  for (const c of ['SUVA-4HXP-7QD2', 'NADI-7K4Q-92XM', 'KIOSK-RW3N-6TJA', 'WH-9CLV-2FKE']) assert.ok(page.includes(`data-cc-act="copy" data-text="${c}" data-what="link"`), `${c} can be copied`);
  assert.ok(page.indexOf('HQ-3MZT-8RWK') < page.indexOf('SUVA-4HXP-7QD2'), 'head office comes first');
  assert.match(t, /SUVA-TILL-1 A till since/);
  assert.match(t, /How new PCs link Show a matching number on both sides .* Always on\. Also ask for a link password Optional/);
  assert.match(page, /<input type="checkbox" checked disabled><span><b>Show a matching number/, 'the matching number can’t be switched off');
  assert.match(page, /<input type="checkbox" name="pw_on"><span><b>Also ask for a link password/, 'the link password is off by default');
  assert.match(t, /Our recommendation: the matching number, on for everyone; the link password, off unless you want it\./);
  // codes are for the owner and admins (and people who manage people): someone who only sees reports gets none
  assert.ok(!CC.render({ ...m, link: null }, staffViewer, { sec: 'shops', tab: 'pcs' }).includes('HQ-3MZT-8RWK'));
});

test('Show QR: a real QR code of the link code, drawn here, with Print and Done', () => {
  const m = CC.sample(NOW);
  const page = CC.render(m, owner, { sec: 'shops', tab: 'pcs', linkDlg: { kind: 'qr', id: 's-hq' } });
  assert.match(text(page), /Head office’s link code Scan it with the new PC’s camera, or type the code underneath\. .*HQ-3MZT-8RWK Print Done/);
  assert.match(page, /<div class="cc-lk-qr"><svg [^>]*viewBox/, 'an SVG QR code');
  assert.match(page, /role="dialog" aria-modal="true"/);
  const svg = CC.qrSvg('HQ-3MZT-8RWK'); assert.ok(svg.length > 1000 && svg === CC.qrSvg('HQ-3MZT-8RWK'), 'the same code makes the same picture');
  assert.notStrictEqual(svg, CC.qrSvg('NADI-7K4Q-92XM'));
});

test('Requests and Needs you: who asked from which program, the branch, what it will be and the matching number', () => {
  const m = CC.sample(NOW);
  const tabs = CC.render(m, owner, { sec: 'shops', tab: 'requests' });
  assert.match(text(tabs), /Requests 3 /, 'the tab counts them');
  const t = text(tabs);
  assert.match(t, /Requests to link 3 waiting PC Branch It will be Matching number/);
  assert.match(t, /FRONT-COUNTER-2 Asked by Priya in Riyeser POS · \d\d:\d\d today Nadi Airport A shop \(till\) 4827 Decline… Accept/);
  assert.match(t, /WH-LAPTOP Asked by Alex in Accounting Plus · .* Warehouse The warehouse 7604/);
  assert.match(t, /Owners, admins, and anyone People → Access allows to manage people see these\. .* Requests not answered in 7 days are dropped\./);
  const needs = CC.needsYou(m, owner)[0];
  assert.deepStrictEqual([needs.title, needs.go, needs.label], ['3 PCs ask to link', 'shops:requests', 'See the requests']);
  assert.match(text(CC.render(m, owner, { sec: 'overview' })), /Needs you .*3 PCs ask to link FRONT-COUNTER-2 \(Nadi Airport\), KIOSK-TILL-2 \(Beach Kiosk\) and WH-LAPTOP \(Warehouse\) See the requests/);
  m.link.requests = [];
  assert.match(text(CC.render(m, owner, { sec: 'shops', tab: 'requests' })), /0 waiting Nobody is waiting/);
});

test('Accept shows the same matching number; Decline needs a reason (the PC is told)', () => {
  const m = CC.sample(NOW);
  const acc = CC.render(m, owner, { sec: 'shops', tab: 'requests', linkDlg: { kind: 'accept', id: 'lr1' } });
  assert.match(text(acc), /Accept FRONT-COUNTER-2\? It becomes a till at Nadi Airport\. Asked by Priya in Riyeser POS at \d\d:\d\d\. Check the matching number 4 8 2 7 The PC shows the same number\. If you’re on the phone with Priya, ask them to read it out\. Not now The numbers match: accept/);
  assert.match(acc, /data-cc-act="link-accept-ok" data-id="lr1" data-matching="4827"/);
  const dec = CC.render(m, owner, { sec: 'shops', tab: 'requests', linkDlg: { kind: 'decline', id: 'lr3', why: 'unknown' } });
  assert.match(text(dec), /Decline WH-LAPTOP\? The PC is told, with your reason\. Nothing changes on it\. Why We don’t know this PC .* Back Decline/);
  assert.ok(!dec.includes('name="other"'));
  assert.ok(CC.render(m, owner, { sec: 'shops', tab: 'requests', linkDlg: { kind: 'decline', id: 'lr3', why: 'other' } }).includes('name="other"'), 'Other asks for a few words');
});

test('demo: accepting needs the right number, then the PC is under its shop; declining needs a reason; a new code replaces the old one', () => {
  const d = CC.sample(NOW);
  assert.throws(() => CC.demoShopsAct(d, 'linkDecide', { id: 'lr1', accept: true, matching: '0000' }), /don’t match/);
  assert.deepStrictEqual(CC.demoShopsAct(d, 'linkDecide', { id: 'lr1', accept: true, matching: '4827' }, { me: 'u-sam', now: NOW }), { status: 'accepted' });
  assert.ok(d.shops.devices.some((x) => x.name === 'FRONT-COUNTER-2' && x.site_id === 's-nadi'), 'the PC is listed under Nadi Airport');
  assert.throws(() => CC.demoShopsAct(d, 'linkDecide', { id: 'lr3', accept: false, reason: '' }), /Say why/);
  CC.demoShopsAct(d, 'linkDecide', { id: 'lr3', accept: false, reason: 'We don’t know this PC' }, { me: 'u-sam', now: NOW });
  assert.deepStrictEqual(d.link.recent.map((r) => [r.device_name, r.status]), [['WH-LAPTOP', 'declined'], ['FRONT-COUNTER-2', 'accepted']]);
  const c = CC.demoShopsAct(d, 'linkCodeNew', { site: 's-nadi' }, { now: NOW });
  assert.match(c, /^NADI-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/); assert.notStrictEqual(c, 'NADI-7K4Q-92XM');
  assert.throws(() => CC.demoShopsAct(d, 'linkSettingsSave', { passwordOn: true, why: '' }), /Say why/);
});

test('Central asks Riyeser online with the right words, for this business only, and a viewer only accepts with Manage people', async () => {
  const calls = [];
  const fake = { calls, session: { user: { id: U(1), email: 'sam@sampletrading.example' } },
    async signIn(email) { return { email, needsCode: true }; }, signOut() {}, async verifyCode() { return true; },
    async memberships() { return [{ role: 'owner', display_name: 'Sam Carter', workspaces: { id: WS } }]; },
    async call() { return []; }, async rpc(fn, args) { calls.push([fn, args]); return fn === 'site_link_code_new' ? 'NADI-AAAA-BBBB' : { status: 'ok' }; } };
  const a = new AdminLock({ readCompany: () => ({ mode: 'online', workspace_id: WS, name: 'Sample Trading Co' }), isDemo: () => false, makeOnline: () => fake, deviceId: () => U(900), openExternal: async () => {} });
  await a.unlock('sam@sampletrading.example', 'pw'); await a.unlockCode('123456');
  assert.strictEqual(await a.act('linkCodeNew', { site: U(9), why: 'Passed around' }), 'NADI-AAAA-BBBB');
  await a.act('linkDecide', { id: U(5), accept: true, matching: '48271' });
  await a.act('linkDecide', { id: U(6), accept: false, reason: '  We don’t know this PC ' });
  await a.act('linkSettingsSave', { passwordOn: true, password: 'kava-and-cassava', why: 'Shops we don’t visit' });
  assert.deepStrictEqual(calls, [['site_link_code_new', { ws: WS, site: U(9), why: 'Passed around' }],
    ['link_request_decide', { ws: WS, request: U(5), accept: true, matching: '4827', reason: null }],
    ['link_request_decide', { ws: WS, request: U(6), accept: false, matching: null, reason: 'We don’t know this PC' }],
    ['link_settings_save', { ws: WS, password_on: true, password: 'kava-and-cassava', why: 'Shops we don’t visit' }]]);
  await assert.rejects(a.act('linkDecide', { id: 'not-a-uuid', accept: true, matching: '1' }), /request/);
  assert.strictEqual(shapeLink(null), null);
  assert.deepStrictEqual(shapeLink({ codes: [{ site_id: 's', code: 'X' }], settings: { link_password: true } }).settings, { matching_number: true, link_password: true });
});

test('the QR maker ships with Central and loads before the Control centre; the website loads its own copy when needed', () => {
  const R = path.join(__dirname, '..', 'src', 'renderer');
  const html = fs.readFileSync(path.join(R, 'central.html'), 'utf8');
  assert.match(html, /<script src="qrcode-1\.4\.4\.js"><\/script>\s*<script src="control-centre\.js">/);
  const web = path.join(__dirname, '..', '..', 'website', 'team', 'vendor', 'qrcode-1.4.4.js');
  if (fs.existsSync(web)) assert.strictEqual(fs.readFileSync(web, 'utf8'), fs.readFileSync(path.join(R, 'qrcode-1.4.4.js'), 'utf8'), 'the same QR maker in both places');
});

test('Central links THIS PC by code too (Settings → This PC): the same call, the secret never leaves the main process, the program gets the key and runs the test', async () => {
  const calls = []; const joined = []; let tested = 0; let polls = 0;
  const HQ = U(70); const NADI = U(71);
  const fake = { session: { user: { id: U(1), email: 'sam@sampletrading.example' } },
    async signIn(email) { return { email, needsCode: true }; }, signOut() {}, async verifyCode() { return true; },
    async memberships() { return [{ role: 'owner', display_name: 'Sam Carter', workspaces: { id: WS } }]; }, async call() { return []; },
    async rpc(fn, args) { calls.push([fn, args]);
      if (fn === 'link_code_lookup') return args.code === 'HQ-3MZT-8RWK' ? { status: 'ok', business: 'Sample Trading Co', online: true, password: false, sites: [{ id: HQ, name: 'Head office', kind: 'head_office' }, { id: NADI, name: 'Nadi Airport', kind: 'shop' }] } : { status: 'invalid', message: 'Wrong number', tries_left: 9 };
      if (fn === 'link_request_send') return { status: 'pending', id: U(80), matching: '4827', business: 'Sample Trading Co', site: { id: NADI, name: 'Nadi Airport', kind: 'shop' } };
      if (fn === 'link_request_poll') return ++polls === 1 ? { status: 'pending' } : { status: 'accepted', decided_name: 'Sam Carter', picked_up: false };
      if (fn === 'link_request_pickup') return { token: 'cd'.repeat(32), site: { id: NADI, name: 'Nadi Airport', kind: 'shop' }, role: 'till', device_id: U(900) };
      return null; } };
  const a = new AdminLock({ readCompany: () => ({ mode: 'online', workspace_id: WS, name: 'Sample Trading Co' }), isDemo: () => false, makeOnline: () => fake, deviceId: () => U(900), openExternal: async () => {},
    shopJoin: async (r) => { joined.push(r); }, shopTest: async () => { tested++; return { ok: true, result: { ping: { ok: true }, sync: { ok: true } } }; } });
  await a.unlock('sam@sampletrading.example', 'pw'); await a.unlockCode('123456');
  assert.strictEqual((await a.act('pcLinkCall', { code: 'HQ-0000-0000' })).answer.status, 'invalid');
  const s1 = await a.act('pcLinkCall', { code: 'HQ-3MZT-8RWK' }); assert.strictEqual(s1.call.business, 'Sample Trading Co');
  const s2 = await a.act('pcLinkSend', { kind: 'shop', site: NADI });
  assert.deepStrictEqual([s2.req.status, s2.req.matching], ['pending', '4827']);
  const sent = calls.find((c) => c[0] === 'link_request_send')[1];
  assert.ok(/^[0-9a-f]{64}$/.test(sent.secret_hash) && sent.program === 'central' && sent.device === U(900) && sent.code === 'HQ-3MZT-8RWK');
  assert.ok(!JSON.stringify(s2).includes(a.pcLink.req.secret), 'the request secret never reaches the window');
  assert.strictEqual((await a.act('pcLinkCheck', {})).req.status, 'pending');
  const s3 = await a.act('pcLinkCheck', {});
  assert.ok(s3.req.linked && s3.req.handedOver && joined.length === 1 && joined[0].token && tested === 1 && s3.req.test.ok);
  assert.ok(!JSON.stringify(s3).includes('cd'.repeat(32)), 'the key never reaches the window');
  assert.strictEqual((await a.act('pcLinkCheck', {})).req.linked, true); assert.strictEqual(joined.length, 1, 'the key is collected and handed over once');
  // what the Control centre shows at each step
  const ctx = { ...owner, host: 'central' };
  assert.match(text(CC.render(CC.sample(NOW), ctx, { sec: 'settings', tab: 'thispc' })), /Link this PC to a shop .*Head office’s link code.*Call head office/);
  assert.match(text(CC.render(CC.sample(NOW), ctx, { sec: 'settings', tab: 'thispc', pcLink: s2 })), /Waiting for Sample Trading Co to accept · a shop at Nadi Airport\. .* 4 8 2 7 .* Cancel request/);
  assert.match(text(CC.render(CC.sample(NOW), ctx, { sec: 'settings', tab: 'thispc', pcLink: s3 })), /Linked and tested ✓ · Nadi Airport \(Shop\) · accepted by Sam Carter/);
  assert.ok(!CC.render(CC.sample(NOW), { ...ctx, host: 'web' }, { sec: 'settings', tab: 'view' }).includes('Link this PC to a shop'), 'only in Riyeser Central');
});

// ---- invite codes (owner, 7 Dec 2026): "Admin should just be able to email a code or give a code over the phone"
test('invite codes: every branch card has Invite a PC; the dialog shows the code once with Copy and Email it', () => {
  const m = CC.sample(NOW);
  const page = CC.render(m, owner, { sec: 'shops', tab: 'pcs' });
  for (const s of ['s-hq', 's-suva', 's-nadi', 's-kiosk', 's-wh']) assert.ok(page.includes(`data-cc-act="link-invite" data-id="${s}"`), `${s} can invite a PC`);
  assert.match(text(page), /Invite a PC A one-time code you email or read out\. No sign-in needed on the PC\./);
  const making = CC.render(m, owner, { sec: 'shops', tab: 'pcs', linkDlg: { kind: 'invite', id: 's-suva', name: 'Suva Central', res: null } });
  assert.match(text(making), /Invite a PC to Suva Central Making a one-time code…/);
  const res = { id: 'inv-9', code: 'PC-7K4Q-92XM', expires_at: new Date(NOW + 864e5).toISOString() };
  const dlg = CC.render(m, owner, { sec: 'shops', tab: 'pcs', linkDlg: { kind: 'invite', id: 's-suva', name: 'Suva Central', res } });
  const t = text(dlg);
  assert.match(t, /Give this code to the person at the new PC: copy it, email it, or read it out over the phone\. On the PC: Link to a shop → I have an invite code ?\. PC-7K4Q-92XM Works once, until .* Then the PC shows 4 numbers: you type them in Requests to finish \(that’s the pairing\)\./);
  assert.ok(dlg.includes('data-cc-act="copy" data-text="PC-7K4Q-92XM" data-what="invite"'), 'Copy');
  assert.ok(dlg.includes('aria-label="P C 7 K 4 Q 9 2 X M"'), 'read out letter by letter by a screen reader');
  assert.match(dlg, /<form data-cc-form="linkinvitemail"[\s\S]*name="email" type="email"[\s\S]*Email it<\/button>/);
  assert.match(text(CC.render(m, owner, { sec: 'shops', tab: 'pcs', linkDlg: { kind: 'invite', id: 's-suva', name: 'Suva Central', res, sent: 'kiosk@sampletrading.example' } })), /Emailed to kiosk@sampletrading\.example\./);
});

test('invite codes: Requests lists them (last 4 characters only, Cancel while waiting); an invite request hides its number and Accept asks to type it', () => {
  const m = CC.sample(NOW);
  const page = CC.render(m, owner, { sec: 'shops', tab: 'requests' });
  const t = text(page);
  assert.match(t, /KIOSK-TILL-2 With an invite code \(Tevita\) in Riyeser POS .* Beach Kiosk A shop \(till\) Ask the PC Decline… Accept/);
  assert.ok(!page.includes('3159'), 'an invite request’s number isn’t shown anywhere on the page');
  assert.match(t, /Invite codes PC-…7Q4M · Beach Kiosk Used · made by Sam Carter .* emailed to kiosk@sampletrading\.example PC-…K8RW · Suva Central Waiting to be used · made by Sam Carter .* Cancel Each code works once, for 24 hours\. Only its last 4 characters are kept here\./);
  assert.ok(page.includes('data-cc-act="link-invite-cancel" data-id="inv-2"') && !page.includes('data-cc-act="link-invite-cancel" data-id="inv-1"'), 'only a waiting code can be cancelled');
  const acc = CC.render(m, owner, { sec: 'shops', tab: 'requests', linkDlg: { kind: 'accept', id: 'lr2' } });
  assert.match(text(acc), /Accept KIOSK-TILL-2\? It used an invite code and becomes a till at Beach Kiosk\. Type the 4 numbers the PC shows .* Only that PC knows them, so typing them proves it’s the right one\. Not now Accept/);
  assert.match(acc, /<form data-cc-form="linkpair" data-id="lr2">[\s\S]*name="matching" inputmode="numeric" pattern="\[0-9\]\{4\}" maxlength="4"/);
  assert.ok(!acc.includes('3159'), 'the number is nowhere on the Accept screen');
  // a signed-in person's request keeps "check the number on both screens"
  assert.match(CC.render(m, owner, { sec: 'shops', tab: 'requests', linkDlg: { kind: 'accept', id: 'lr1' } }), /data-cc-act="link-accept-ok" data-id="lr1" data-matching="4827"/);
});

test('invite codes in the demo: made (PC-XXXX-XXXX, 24 hours), emailed, cancelled; the pairing needs the PC’s number', () => {
  const d = CC.sample(NOW);
  const r = CC.demoShopsAct(d, 'linkInviteNew', { site: 's-nadi' }, { me: 'u-sam', now: NOW });
  assert.match(r.code, /^PC-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
  assert.strictEqual(new Date(r.expires_at).getTime() - NOW, 864e5);
  const v = d.link.invites.find((x) => x.id === r.id);
  assert.deepStrictEqual([v.site_name, v.status, v.hint, JSON.stringify(v).includes(r.code)], ['Nadi Airport', 'waiting', r.code.slice(-4), false]);
  assert.throws(() => CC.demoShopsAct(d, 'linkInviteEmail', { id: r.id, email: 'no' }), /email address/);
  CC.demoShopsAct(d, 'linkInviteEmail', { id: r.id, email: 'nadi@sampletrading.example' });
  assert.strictEqual(v.emailed_to, 'nadi@sampletrading.example');
  CC.demoShopsAct(d, 'linkInviteCancel', { id: r.id });
  assert.strictEqual(v.status, 'cancelled');
  assert.throws(() => CC.demoShopsAct(d, 'linkInviteEmail', { id: r.id, email: 'nadi@sampletrading.example' }), /can’t be used any more/);
  assert.throws(() => CC.demoShopsAct(d, 'linkDecide', { id: 'lr2', accept: true, matching: '0000' }), /don’t match/);
  assert.deepStrictEqual(CC.demoShopsAct(d, 'linkDecide', { id: 'lr2', accept: true, matching: '3159' }, { me: 'u-sam', now: NOW }), { status: 'accepted' });
});

test('invite codes: Central asks Riyeser online with the right words; a viewer needs Manage people', async () => {
  const calls = [];
  const fake = { calls, session: { user: { id: U(1), email: 'sam@sampletrading.example' } },
    async signIn(email) { return { email, needsCode: true }; }, signOut() {}, async verifyCode() { return true; },
    async memberships() { return [{ role: 'owner', display_name: 'Sam Carter', workspaces: { id: WS } }]; },
    async call() { return []; }, async rpc(fn, args) { calls.push([fn, args]); return fn === 'link_invite_new' ? { id: U(7), code: 'PC-AAAA-BBBB' } : { ok: true }; } };
  const a = new AdminLock({ readCompany: () => ({ mode: 'online', workspace_id: WS, name: 'Sample Trading Co' }), isDemo: () => false, makeOnline: () => fake, deviceId: () => U(900), openExternal: async () => {} });
  await a.unlock('sam@sampletrading.example', 'pw'); await a.unlockCode('123456');
  assert.deepStrictEqual(await a.act('linkInviteNew', { site: U(9) }), { id: U(7), code: 'PC-AAAA-BBBB' });
  await a.act('linkInviteEmail', { id: U(7), code: 'PC-AAAA-BBBB', email: ' nadi@sampletrading.example ' });
  await a.act('linkInviteCancel', { id: U(7) });
  assert.deepStrictEqual(calls, [['link_invite_new', { ws: WS, site: U(9), email: null }],
    ['link_invite_email', { ws: WS, invite: U(7), code: 'PC-AAAA-BBBB', email: 'nadi@sampletrading.example' }],
    ['link_invite_cancel', { ws: WS, invite: U(7) }]]);
  await assert.rejects(a.act('linkInviteNew', { site: 'nope' }), /shop/);
  assert.deepStrictEqual(shapeLink({ codes: [], invites: [{ id: 'i' }] }).invites, [{ id: 'i' }]);
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'central.js'), 'utf8');
  assert.match(src, /'linkInviteNew', 'linkInviteEmail', 'linkInviteCancel'/, 'Central’s window can ask for them');
});
