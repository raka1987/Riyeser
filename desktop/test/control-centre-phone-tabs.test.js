// Communications › Add phone, Connection check and Sites & relay (Riyeser Central only). They read the phone system
// Central runs on this PC (link:status, link:relay-checks) and act through the same functions as the Office phones
// window. On a PC that doesn't run the phones they say where to go, and they never show made-up phones.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const CC = require('../src/renderer/control-centre');

const now = Date.UTC(2026, 10, 30, 0, 0);
const owner = { host: 'central', admin: true, owner: true, biz: true, online: true, now };
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const running = { here: true, running: true, state: 'running', phones: 1, onCalls: 0, found: 2, linkOffice: false, pc: 'MSI' };
const sys = (o = {}) => ({
  state: 'running', host: '192.168.1.20', offline: false, addressStable: true, firewall: true, sleepNote: null, siteName: 'Suva',
  people: [{ ext: '101', name: 'Ricky Mcculloch' }, { ext: '102', name: 'Front desk' }],
  found: [{ mac: '805ec01a243e', macText: '80:5E:C0:1A:24:3E', vendor: 'yealink', vendorName: 'Yealink', model: 'T31P', ip: '192.168.1.60' }],
  phones: [{ mac: '001565000001', ext: '101', name: 'Ricky Mcculloch', vendorName: 'Yealink', model: 'T33G', ip: '192.168.1.41', registered: true, state: 'connected' },
    { mac: '001565000002', ext: '102', name: 'Front desk', vendorName: 'Grandstream', model: 'GRP2602', ip: '192.168.1.42', registered: false, state: 'set up, not connected now', lastRegistered: new Date(now - 3 * 3600e3).toISOString() }],
  relay: { state: 'connected', connected: true },
  ...o });
const ctx = (o = {}) => ({ ...owner, phones: running, phoneSys: sys(), ...o });
const page = (tab, c = ctx(), m = CC.sample(now)) => CC.render(m, c, { sec: 'communications', tab });

test('the three tabs are in Communications in Riyeser Central, and not on the website', () => {
  const labels = (c) => CC.tabsOf('communications', c, 'simple').filter((t) => !t.planned).map((t) => t.label);
  assert.deepStrictEqual(labels(owner), ['Overview', 'Extensions', 'Desk phones', 'Add phone', 'Connection check', 'Ring groups', 'Sites & relay', 'Call history']);
  assert.deepStrictEqual(labels({ ...owner, host: 'web' }), ['Overview', 'Extensions', 'Desk phones', 'Ring groups', 'Call history']);
  const site = fs.readFileSync(path.join(__dirname, '..', '..', 'website', 'team', 'control-centre.js'), 'utf8');
  assert.strictEqual(site, fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'control-centre.js'), 'utf8'), 'the website has the same file');
});

test('Add phone: new phones found on the network, each with an extension to choose and Give; the counts show on the tab', () => {
  const html = page('add');
  assert.match(text(html), /Found on your network/);
  assert.match(html, /Yealink T31P<\/b><small class="cc-sub">80:5E:C0:1A:24:3E/);
  assert.match(html, /<select data-cc-ext[^>]*><option value="101">101 · Ricky Mcculloch<\/option><option value="102">102 · Front desk<\/option><\/select>/);
  assert.match(html, /data-cc-act="phone-assign" data-mac="805ec01a243e" data-vendor="yealink"/);
  assert.match(html, /data-cc-act="phone-ignore" data-mac="805ec01a243e"/);
  assert.match(html, /data-cc-tab="add">Add phone <i class="cc-cnt w">1<\/i>/, 'one new phone waiting');
  assert.match(text(html), /can’t call outside numbers or emergency services/);
  // nothing found: how to plug one in, no Give buttons
  const none = page('add', ctx({ phoneSys: sys({ found: [] }) }));
  assert.match(text(none), /No new phones right now/); assert.ok(!/phone-assign/.test(none));
});

test('Add phone: the settings for setting a phone up by hand show everything except the password, which is copied', () => {
  const html = page('add', ctx({ phoneManual: { server: '192.168.1.20', port: 5060, username: '102', password: 's3cret-pass', name: 'Front desk' } }));
  assert.match(text(html), /Server 192\.168\.1\.20 Port 5060 User name 102 Password Hidden/);
  assert.ok(!html.includes('s3cret-pass'), 'the password is never drawn');
  assert.match(html, /data-cc-act="phone-copy"/);
  assert.match(html, /<option value="102" selected>/);
});

test('Connection check: each part of the phone system, a fix where there is one, and every desk phone with Ring it or Restart', () => {
  const html = page('check', ctx({ phoneSys: sys({ firewall: false, addressStable: false, sleepNote: 'x' }) }));
  const t = text(html);
  assert.match(t, /Phone system on this PC Running\. Phones reach it at 192\.168\.1\.20\. OK/);
  assert.match(html, /data-cc-act="phones-firewall">Allow the phones/);
  assert.match(t, /keeps changing this PC’s address/); assert.match(t, /Sleep Windows may put this PC to sleep/);
  assert.match(html, /data-cc-act="phone-find" data-mac="001565000001"/, 'a connected phone can be rung');
  assert.ok(!/phone-find" data-mac="001565000002"/.test(html), 'an offline phone can’t ring');
  assert.match(t, /Offline since 3 h ago/);
  assert.match(html, /data-cc-act="phone-restart" data-mac="001565000002" data-name="Front desk"/);
  // the problems count on the tab: firewall, address, sleep and the offline phone
  assert.match(html, /data-cc-tab="check">Connection check <i class="cc-cnt w">4<\/i>/);
  // all good: no count
  const ok = sys(); ok.phones = ok.phones.map((x) => ({ ...x, registered: true }));
  assert.ok(!/data-cc-tab="check">Connection check <i/.test(page('check', ctx({ phoneSys: ok }))));
});

test('Sites & relay: the relay, this site and the checklist with its one-click fixes', () => {
  const rc = { unused: false, summary: { cls: 'warn', text: '1 thing to fix' }, steps: [
    { k: 'internet', title: 'Internet', s: 'ok', t: 'Connected.' },
    { k: 'ports', title: 'Router ports open from the internet', s: 'warn', t: 'Closed.', fix: { act: 'retryupnp', label: 'Try again automatically' }, how: ['Open your router’s page.'] },
    { k: 'service', title: 'Relay service running', s: 'fail', t: 'Not set up.', fix: { act: 'relayhost', label: 'Set it up' } },
    { k: 'name', title: 'Web name points here', s: 'warn', t: 'Muted.', muted: true }] };
  const html = page('sites', ctx({ relayChecks: rc }));
  const t = text(html);
  assert.match(t, /The relay On · 3 sites joined/); assert.match(t, /This site Connected as Suva/);
  assert.match(html, /data-cc-act="relay-fix" data-fix="retryupnp">Try again automatically/);
  assert.match(t, /Open your router’s page\./);
  assert.ok(!/data-fix="relayhost"/.test(html), 'a fix that needs the Office phones window opens it instead');
  assert.match(html, /Relay service running[\s\S]*?data-cc-act="phones-open"/);
  assert.ok(!t.includes('Web name points here'), 'muted steps are left out');
  assert.match(html, /data-web="phones">Branches and join codes/);
  assert.match(text(page('sites', ctx({ relayChecks: { unused: true, steps: [] } }))), /Not used yet/);
  assert.match(text(page('sites', ctx({ relayChecks: null }))), /Checking…/);
});

test('on a PC that does not run the phones: where they run, the offer to run them here, and no controls for phones', () => {
  const c = { ...owner, phones: { here: false, running: false, state: 'off', linkOffice: false, pc: 'FRONT' } };
  for (const tab of ['add', 'check', 'sites']) {
    const html = page(tab, c);
    assert.match(text(html), /The office phones run on HQ-SERVER/, tab);
    assert.match(html, /data-cc-act="phones-on"/, tab);
    assert.ok(!/phone-assign|phone-restart|relay-fix|phones-firewall/.test(html), `${tab}: nothing to press for phones that aren't here`);
  }
});

test('the tabs work without the internet: they only need the phone system on this PC', () => {
  const m = { ...CC.sample(now), comms: null };
  const html = page('add', ctx({ online: false }), m);
  assert.match(html, /phone-assign/); assert.ok(!/needs an internet connection/.test(html));
});

test('Riyeser Central handles every button these tabs draw, with the phone system’s own functions', () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'central.js'), 'utf8');
  const html = page('add', ctx({ phoneManual: { server: 'x', port: 1, username: '101', password: 'p' } })) + page('check', ctx({ phoneSys: sys({ firewall: false }) }))
    + page('sites', ctx({ relayChecks: { unused: false, steps: [{ k: 'test', s: 'warn', t: '', fix: { act: 'testcall', label: 'Test call' } }] } }));
  const acts = [...new Set([...html.matchAll(/data-cc-act="([a-z-]+)"/g)].map((x) => x[1]))];
  for (const a of acts) assert.ok(js.includes(`name === '${a}'`), `central.js handles ${a}`);
  for (const ch of ['link:assign', 'link:ignore', 'link:manual', 'link:copy', 'link:findPhone', 'link:restartPhone', 'link:recheckAddress', 'link:firewall', 'link:relay-checks', 'link:relay-fix', 'link:status'])
    assert.ok(js.includes(`'${ch}'`), ch);
  const host = fs.readFileSync(path.join(__dirname, '..', 'src', 'link', 'host.js'), 'utf8');
  for (const ch of ['link:assign', 'link:ignore', 'link:manual', 'link:copy', 'link:findPhone', 'link:restartPhone', 'link:recheckAddress', 'link:firewall', 'link:relay-checks', 'link:relay-fix', 'link:status'])
    assert.ok(host.includes(`handle('${ch}'`), `the phone system answers ${ch}`);
});
