// The office phone system's engine and everything its screens can ask for (POS: the owner's Phase 2, 29 Nov 2026).
// One building block for both hosts: Riyeser Link Office (link-main.js), and Riyeser Central, which runs the office
// phones on the chosen PC so Link Office no longer has to be installed. Both keep the phones' data in
// %APPDATA%\Riyeser Link Office (userData), so moving the phones from Link Office to Central needs nothing re-entered.
// Only one of them may run the phones on a PC at a time (they would share the phone ports).
const { ipcMain, powerMonitor, safeStorage, net, Notification, dialog, clipboard, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const TEAM_URL = 'https://riyeser.com/link/';

/**
 * createPhoneHost({ app, name, userData, getWin, onChange, startWithWindows: { get, set }, backups: () => backupUi | null })
 * -> { makeService, registerIpc, checkPc, logLine, get service, get cloud, get store }
 * name: the program shown in notifications ("Riyeser Link Office" or "Riyeser Central").
 */
function createPhoneHost(opts) {
  const { app, name: NAME, userData } = opts;
  const getWin = opts.getWin || (() => null);
  const onChange = opts.onChange || (() => {});
  const backups = opts.backups || (() => null);
  const startsWithWindows = () => (opts.startWithWindows ? opts.startWithWindows.get() : false);
  const startWithWindows = (on) => (opts.startWithWindows ? opts.startWithWindows.set(on) : null);
  let win = null; let service = null; let store = null; let cloud = null; let sleepNote = null; let firewall = null;

  function logLine(level, text) {
    try {
      const f = path.join(userData, 'logs', 'link.log');
      fs.mkdirSync(path.dirname(f), { recursive: true });
      try { if (fs.statSync(f).size > 2 * 1024 * 1024) fs.renameSync(f, `${f}.old`); } catch { /* new file */ }
      fs.appendFileSync(f, `${new Date().toISOString()} ${level.toUpperCase()} ${text}\n`);
    } catch { /* logging is a nice-to-have */ }
  }
  function seal(s) { return safeStorage.isEncryptionAvailable() ? `enc:${safeStorage.encryptString(s).toString('base64')}` : s; }
  function unseal(s) { return String(s).startsWith('enc:') ? safeStorage.decryptString(Buffer.from(String(s).slice(4), 'base64')) : s; }
  function makeService() {
    const { Store } = require('../core/store');
    const { Online } = require('../core/online');
    const { centralOnline } = require('./sync');
    const { PhoneService } = require('./service');
    store = new Store(path.join(userData, 'data'));
    const appData = app.getPath('appData');
    const fetchFn = (url, opts) => net.fetch(url, opts);
    const own = new Online({ store, fetchFn, appData, appVersion: app.getVersion(), deviceName: os.hostname(), platform: process.platform });
    const central = centralOnline({ appData, phoneStore: store, fetchFn });
    // mdns: answer riyeser-office.local on the office network; netConfig: routers and DNS suffixes from Windows (read only)
    service = new PhoneService({ store, appData, clients: () => [own, central], seal, unseal, log: logLine, mdns: {}, hostname: os.hostname(),
      netConfig: process.platform === 'win32' ? () => require('./windows').readNetConfig() : null });
    service.online = own;
    // The Phones page on riyeser.com/link: a heartbeat every 5 minutes, and changes from the website every 30 seconds.
    const { LinkCloud } = require('./cloud');
    cloud = new LinkCloud({ service, clients: () => [own, central], appData, version: app.getVersion(), pcName: os.hostname() });
    cloud.on('change', () => service.emit('change'));
    // the Riyeser relay (1.3.0): other sites and phones at home, when the business has it switched on
    service.opts.relayConfig = () => cloud.relayConfig();
    // 1.3.1: the guided checklist (Connect your branches), its fixes, Advanced checks for admins, and one notification
    // when calls to the other sites stop working (never pop-ups asking to fix things)
    const { RelayChecks, memoryStore } = require('./relaychecks');
    service.relayChecks = new RelayChecks({ service, cloud, isWin: process.platform === 'win32', powerMonitor, sleepNote: () => sleepNote,
      notify: (title, body) => { if (Notification.isSupported()) new Notification({ title, body, silent: false }).show(); },
      makeOnline: () => new Online({ store: memoryStore(store), fetchFn, appData, appVersion: app.getVersion(), deviceName: os.hostname(), platform: process.platform }) });
    service.relayChecks.watch();
    let pending = null;
    service.on('change', () => {   // tell the window, at most every 300 ms
      if (pending) return;
      pending = setTimeout(() => { pending = null; if ((win = getWin()) && !win.isDestroyed()) win.webContents.send('link:changed', true); onChange(); }, 300);
    });
    service.prevFound = 0;
    // the router gave this PC a new address: the phones have been moved to it; say so by the clock too
    service.on('address-changed', (c) => {
      if (!Notification.isSupported()) return;
      new Notification({ title: NAME, body: `Your PC's address changed from ${c.from} to ${shortTo(c.from, c.to)} — phones updated.${c.unstable ? ' This keeps happening: reserve this PC\'s address in your router (Settings → This PC\'s address).' : ''}`, silent: true }).show();
    });
    return service;
  }
  /** "192.168.1.20" -> "192.168.1.35" shows as ".35" when only the last part changed. */
  function shortTo(from, to) { const a = String(from).split('.'); const b = String(to).split('.'); return a.length === 4 && b.length === 4 && a.slice(0, 3).join('.') === b.slice(0, 3).join('.') ? `.${b[3]}` : to; }
  function relayHostBrief() {
    const rc = service && service.relayChecks; if (!rc) return null;
    const h = rc.cache.host;
    if (!h || Date.now() - (rc.cache.hostAt || 0) > 60000) rc.hostFacts().catch(() => null);
    return h ? { installed: !!h.installed, running: !!h.health, relay: h.health && h.health.relay, region: h.health && h.health.region, removed: !!(h.health && h.health.removed) } : null;
  }
  async function checkPc() {
    const w = require('./windows');
    try { sleepNote = w.sleepWarning(await w.readSleep()); } catch { sleepNote = null; }
    try { firewall = await w.firewallRuleExists(); } catch { firewall = null; }
  }

  function handle(name, fn) {
    ipcMain.handle(name, async (_e, ...args) => { try { return { ok: true, data: await fn(...args) }; } catch (e) { return { ok: false, error: e.message } } });
  }
  function registerIpc() {
    handle('link:status', () => ({ ...service.status(), version: app.getVersion(), sleepNote, firewall, signedIn: !!service.online.session, startWithWindows: startsWithWindows(),
      adapters: service.adapters(), cloud: cloud ? cloud.state : null, platform: process.platform,
      // 1.3.1: "This PC is the relay" on the Overview (from the last check; refreshed in the background)
      relayHost: relayHostBrief() }));
    handle('link:assign', (mac, ext, vendor) => service.assign(mac, ext, vendor));
    handle('link:unassign', (mac) => service.unassign(mac));
    handle('link:label', (mac, fields) => service.label(mac, fields || {}));
    handle('link:replace', (oldMac, newMac, vendor) => service.replacePhone(oldMac, newMac, vendor));
    handle('link:ignore', (mac) => service.ignore(mac));
    // 1.2.3: many phones at once, and each phone's own panel
    handle('link:bulkPreview', (rows, opts) => require('../renderer/link-bulk').preview(rows || [], { ...service.bulkContext(), ...(opts || {}) }));
    handle('link:bulkAdd', (rows, opts) => service.bulkAdd(rows, opts || {}));
    handle('link:bulk', (action, macs, opts) => service.bulk(action, macs, opts || {}));
    handle('link:restartPhone', (mac, reboot) => service.restartPhone(mac, { reboot: reboot !== false }));
    handle('link:findPhone', (mac) => service.findPhone(mac));
    handle('link:phoneSettings', (mac, settings) => service.phoneSettings(mac, settings || {}));
    handle('link:movePhone', (mac, to) => service.movePhone(mac, to || {}));
    handle('link:addShared', (name, ext) => service.newShared(name, ext));
    handle('link:openFile', async (kinds) => {   // "Import a CSV": the file's text (up to 1 MB), read here
      const r = await dialog.showOpenDialog(getWin(), { title: 'Import desk phones', properties: ['openFile'], filters: [{ name: 'CSV or text', extensions: kinds || ['csv', 'txt'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      if (fs.statSync(r.filePaths[0]).size > 1024 * 1024) throw new Error('That file is too big. Up to 1 MB (about 10,000 phones).');
      return { name: path.basename(r.filePaths[0]), text: fs.readFileSync(r.filePaths[0], 'utf8') };
    });
    handle('link:saveTemplate', async () => {
      const r = await dialog.showSaveDialog(getWin(), { title: 'Save the desk phones template', defaultPath: path.join(app.getPath('documents'), 'Riyeser desk phones template.csv'), filters: [{ name: 'CSV', extensions: ['csv'] }] });
      if (r.canceled || !r.filePath) return null;
      fs.writeFileSync(r.filePath, require('../renderer/link-bulk').csvTemplate()); return r.filePath;
    });
    handle('link:openPhonePage', (ip) => { if (!require('./netinfo').isPrivate(ip) || !/^\d{1,3}(\.\d{1,3}){3}$/.test(String(ip))) throw new Error('That phone isn\'t on the office network.'); return shell.openExternal(`http://${ip}/`).then(() => true); });
    handle('link:site-name', (name) => service.setSiteName(name));
    // the head office PC can run the Riyeser relay itself (Settings → Connect your branches → This PC as the relay)
    handle('link:relay-host-state', () => require('./windows').relayHostState());
    // 1.3.1 o: { code (set-up code from the website) | make: { region, replaces } (an unlocked admin makes the code here),
    //            advanced: { domain, provider: 'cloudflare' | 'namecheap', secret } (optional: your own web name) }
    // The code gives this relay its own new key (never copied from another PC); the key and any DNS token or password
    // go to the installer as files in this run's own temp folder, which the installer reads and deletes.
    // Before 1.3.1 (still accepted): { domain, region, id, ddnsPassword }.
    handle('link:relay-host', async (o) => {
      const w = require('./windows');
      const relayDir = path.join(__dirname, '..', 'relay').replace('app.asar', 'app.asar.unpacked');
      o = o || {};
      let claim = null;
      if (o.make) { const c = await service.relayChecks.adminRpc('link_relay_enroll_code', { region: o.make.region || '', replaces: o.make.replaces || null, host: (o.advanced && o.advanced.domain) || null }); o.code = c.code; }
      if (o.code) claim = await cloud.claimRelayCode(o.code);
      const adv = o.advanced && o.advanced.provider ? o.advanced : (o.ddnsPassword ? { provider: 'namecheap', secret: o.ddnsPassword } : null);
      const secret = adv ? (adv.provider === 'namecheap' ? w.checkDdnsPassword(adv.secret) : String(adv.secret || '').trim()) : '';
      if (adv && adv.provider === 'cloudflare' && !/^[A-Za-z0-9_-]{20,200}$/.test(secret)) throw new Error('That doesn\'t look like a Cloudflare API token. Make one on Cloudflare: My Profile → API Tokens → Create token → "Edit zone DNS", for your domain only.');
      const domain = claim ? (claim.dns ? claim.host : claim.host) : (o.domain || (adv && adv.domain) || 'relay.riyeser.com');
      const region = claim ? claim.region : o.region; const id = claim ? claim.relay_id : o.id;
      const r = await w.runElevatedScript((result) => {
        const dir = path.dirname(result); let ddns = null; let secretFile = '';
        // in this run's own temp folder (only this Windows user), deleted by the installer and again when the run ends
        if (secret) { const f = path.join(dir, 'ddns.txt'); fs.writeFileSync(f, secret, { mode: 0o600 }); ddns = { provider: adv.provider, file: f }; }
        if (claim) { secretFile = path.join(dir, 'relay-key.txt'); fs.writeFileSync(secretFile, claim.key, { mode: 0o600 }); }
        return w.relayHostScript({ script: path.join(relayDir, 'deploy', 'windows', 'install-relay.ps1'), relayDir, domain, region, id, ddns, secretFile, noDns: claim ? !claim.dns : false, priority: claim && claim.priority }, result);
      });
      if (claim) claim.key = null;
      service.relayChecks.cache.host = null;
      logLine('info', `Run the Riyeser relay on this PC: ${r.ok ? 'installed' : r.why || 'didn\'t finish'}${claim ? ` (relay ${id}${claim.replaces ? `, taking over from ${claim.replaces}` : ''})` : ''}${adv ? ` (with ${adv.provider} for the web name)` : ''}.`);
      if (service.relay) { service.relay.configAt = 0; setTimeout(() => service.relay && service.relay.nudge(), 5000); }
      return { ok: !!r.ok, relay: id, replaces: claim && claim.replaces, out: String(r.out || r.why || '').replace(/select relay_register\([^)]*\);?/g, '[see REGISTER.sql]').replace(/RESULT \{.*\}/g, '').slice(-2000) };
    });
    // 1.3.1: Stop using this PC as the relay (owners and admins: Advanced checks unlocked). keep: another PC has taken over
    // already (or will), so don't remove it from Riyeser from here. Windows asks for permission.
    handle('link:relay-stop', async (o) => {
      service.relayChecks.requireAdmin();
      const w = require('./windows');
      const relayDir = path.join(__dirname, '..', 'relay').replace('app.asar', 'app.asar.unpacked');
      const r = await w.runElevatedScript((result) => w.relayUninstallScript({ script: path.join(relayDir, 'deploy', 'windows', 'install-relay.ps1'), relayDir, keepRegistration: !!(o && o.keep) }, result));
      const p = w.parseUninstall(r);
      service.relayChecks.cache.host = null;
      logLine('info', `Stop using this PC as the relay: ${p.ok ? 'removed' : r.why || 'didn\'t finish'}${p.left ? ' (and from Riyeser)' : ''}${p.removedMappings ? `, ${p.removedMappings} router port forwards removed` : ''}${p.logsZip ? `, logs kept in ${p.logsZip}` : ''}.`);
      if (service.relay) { service.relay.configAt = 0; service.relay.nudge(); }
      return p;
    });
    handle('link:relay-checks', (force) => service.relayChecks.list({ force: !!force }));
    handle('link:relay-run', (step) => service.relayChecks.run(String(step || '')));
    handle('link:relay-fix', async (act) => {
      const rc = service.relayChecks;
      if (act === 'testcall') return rc.testCall();
      if (act === 'retryupnp') return rc.retryUpnp();
      if (act === 'reregister') return rc.reregister();
      if (act === 'checkoutside') return rc.run('ports');
      if (act === 'keepawake') { const w = require('./windows'); const r = await w.runElevatedScript((f) => w.keepAwakeScript(f)); await checkPc(); rc.cache.host = null; return r; }
      throw new Error('Unknown fix.');
    });
    handle('link:relay-mute', (k, on) => service.relayChecks.mute(k, on !== false));
    handle('link:relay-ns', (domain) => service.relayChecks.nameservers(String(domain || '').split('.').slice(-2).join('.')));
    handle('link:relay-admin-unlock', (email, password) => service.relayChecks.unlock(email, password));
    handle('link:relay-admin-code', (code) => service.relayChecks.unlockCode(code));
    handle('link:relay-admin-lock', () => service.relayChecks.lock());
    // Advanced checks (admins): raw details, a set-up code for another PC, force a relay, reset this site's pass, re-register
    handle('link:relay-admin', async (action, a) => {
      const rc = service.relayChecks; rc.requireAdmin();
      if (action === 'details') return { ...(await rc.details()), log: ((await require('./windows').relayCheck().catch(() => null)) || {}).log || [] };
      if (action === 'code') return rc.adminRpc('link_relay_enroll_code', { region: (a && a.region) || '', replaces: (a && a.replaces) || null, host: (a && a.host) || null });
      if (action === 'force') return (await service.relay.force(String(a && a.relay))).relay;
      if (action === 'resetpass') return rc.resetPass();
      if (action === 'reregister') return rc.reregister();
      if (action === 'remove') return rc.adminRpc('link_relay_manage', { relay_id: String(a && a.relay), action: 'remove', confirm: !!(a && a.confirm) });
      throw new Error('Unknown action.');
    });
    handle('link:relay-retry', () => { if (service.relay) { service.relay.configAt = 0; service.relay.nudge(); } return service.status().relay; });
    handle('link:addPerson', (name, ext) => service.addPerson({ name, ext }));
    handle('link:removePerson', (id) => service.removePerson(id));
    handle('link:manual', (ext) => service.manual(ext));
    handle('link:resetPassword', async (ext) => {
      const r = await dialog.showMessageBox(getWin(), { type: 'question', buttons: ['Make a new password', 'Cancel'], defaultId: 1, cancelId: 1, title: NAME,
        message: `Make a new password for extension ${ext}?`, detail: 'Phones using the old one stop working until they get the new one. Desk phones set up by Riyeser Link Office get it when they restart.' });
      return r.response === 0 ? service.resetPassword(ext) : null;
    });
    handle('link:dnd', (ext, on) => service.setDnd(ext, on));
    handle('link:copy', (text) => { clipboard.writeText(String(text || '')); return true; });
    handle('link:sync', () => service.sync());
    handle('link:signIn', async (email, password) => {
      const si = await service.online.signIn(String(email || '').trim(), String(password || ''));
      // S11: two-step sign-in needs its code; Riyeser Central asks for it, and this PC's plan follows from there
      if (si && si.needsCode) throw new Error('This account uses two-step sign-in. Sign in in Riyeser Central (Company page), which asks for your code, then open Riyeser Link Office again.');
      const r = await service.sync(); if (cloud) cloud.report('signed in').catch(() => null); return r; });
    handle('link:signOut', () => { service.online.signOut(); return true; });
    handle('link:openTeam', () => shell.openExternal(TEAM_URL).then(() => true));
    handle('link:openPhonesPage', () => shell.openExternal(`${TEAM_URL}?phones`).then(() => true));
    handle('link:openRingGroups', () => shell.openExternal(`${TEAM_URL}?rings`).then(() => true));   // Management › Ring groups on riyeser.com/link
    handle('link:report', () => (cloud ? cloud.report('button').then((r) => (cloud.poll().catch(() => 0), r)) : null));
    handle('link:recheck', async () => { await checkPc(); await service.sync().catch(() => null); return service.checkLicence(); });
    handle('link:firewall', async () => { firewall = await require('./windows').addFirewallRule(process.execPath, service.status().httpPort); return firewall; });
    handle('link:adapter', (name) => service.chooseAdapter(name));
    handle('link:phoneAddress', (mode) => service.setPhoneAddress(mode));
    handle('link:recheckAddress', async () => { await service.refreshNet(); await service.checkNetwork('check'); await service.refreshNames(); return service.names(); });
    // the router's own page (http://<router>/), only for a private address, for "Reserve this PC's address"
    handle('link:openRouter', (ip) => { if (!require('./netinfo').isPrivate(ip) || !/^\d{1,3}(\.\d{1,3}){3}$/.test(String(ip))) throw new Error('That isn\'t a router on the office network.'); return shell.openExternal(`http://${ip}/`).then(() => true); });
    // "Use a fixed address" (optional): only when the owner chooses it, with Windows' permission prompt, a clear warning,
    // a check that the router can still be reached (else it goes back to automatic by itself), and an undo
    handle('link:fixedAddress', async (wanted) => {
      const w = require('./windows'); const { inCidr, isPrivate } = require('./netinfo');
      await service.refreshNet();
      const info = service.adapterInfo();
      if (!info || !info.gateway) throw new Error('Windows didn\'t say how this network adapter is set up, so Riyeser Link Office won\'t change it. Reserve the address in your router instead.');
      if (!info.dhcp) throw new Error('This adapter already has a fixed address.');
      const address = String(wanted || info.address).trim();
      if (!isPrivate(address) || !inCidr(address, `${info.address}/${info.prefix}`) || address === info.gateway) throw new Error(`Choose an address on this network (${info.address}/${info.prefix}), not the router's.`);
      const r0 = await dialog.showMessageBox(getWin(), { type: 'warning', buttons: ['Use a fixed address', 'Cancel'], defaultId: 1, cancelId: 1, title: NAME,
        message: `Give this PC the fixed address ${address} on "${info.alias}"?`,
        detail: 'A DHCP reservation in your router is better, and is what we recommend. A fixed address is set on this PC only, so the router doesn\'t know about it: if the router later gives the same address to another device, both stop working properly. Only do this if your router can\'t reserve addresses, and preferably with an address outside the range your router hands out.\n\nWindows asks for permission. If this PC can\'t reach the router afterwards, it goes back to automatic by itself within about 20 seconds. You can undo it any time under Settings → This PC\'s address.' });
      if (r0.response !== 0) return null;
      const r = await w.runElevatedScript((res) => w.fixedAddressScript({ alias: info.alias, address, prefix: info.prefix, gateway: info.gateway, dns: info.dns }, res));
      if (r.ok) { service.setSettings({ fixedAddress: { alias: info.alias, address, prefix: info.prefix, gateway: info.gateway, at: new Date().toISOString(), was: 'dhcp' } }); service.log('info', `This PC now has the fixed address ${address} on ${info.alias} (was automatic, from the router). Undo under Settings.`); }
      else service.log('warn', `The fixed address wasn't set: ${r.why === 'in-use' ? `another device already uses ${address}` : r.why === 'no-router' ? 'the router couldn\'t be reached with it, so it went back to automatic' : 'Windows\' permission wasn\'t given'}.`);
      await service.refreshNet(); await service.checkNetwork('fixed address');
      return r;
    });
    handle('link:undoFixed', async () => {
      const w = require('./windows'); const f = service.settings().fixedAddress;
      if (!f) return null;
      const r = await w.runElevatedScript((res) => w.dhcpScript(f.alias, res));
      if (r.ok) { service.setSettings({ fixedAddress: null }); service.log('info', `${f.alias} is back on automatic (the router gives this PC its address).`); }
      await service.refreshNet(); await service.checkNetwork('fixed address');
      return r;
    });
    handle('link:dismissIp', () => service.dismissIpNotice());
    handle('link:startWithWindows', (on) => { startWithWindows(!!on); return startsWithWindows(); });
    handle('link:allowPublic', async (on) => { service.setSettings({ allowPublic: !!on }); if (service.pbx) { await service.stopPbx(); await service.checkLicence(); } return !!on; });
    handle('link:export', async () => {
      const { exportSettings } = require('./portable');
      const r = await dialog.showSaveDialog(getWin(), { title: 'Export Riyeser Link Office settings', defaultPath: path.join(app.getPath('documents'), `Riyeser Link Office settings ${new Date().toISOString().slice(0, 10)}.json`),
        filters: [{ name: 'Riyeser Link Office settings', extensions: ['json'] }] });
      if (r.canceled || !r.filePath) return null;
      fs.writeFileSync(r.filePath, JSON.stringify(exportSettings({ directory: service.directory, store }), null, 2));
      return r.filePath;
    });
    handle('link:import', async () => {
      const { importSettings } = require('./portable');
      const r = await dialog.showOpenDialog(getWin(), { title: 'Import Riyeser Link Office settings', properties: ['openFile'], filters: [{ name: 'Riyeser Link Office settings', extensions: ['json'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      const out = importSettings({ directory: service.directory, store, data: JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')) });
      service.emit('change');
      return out;
    });
    if (backups()) handle('backup:now', async () => (await backups().backUpNow({ quiet: true })).file);   // OWNER-BACKUP
    if (backups()) handle('backup:restore', () => backups().restoreFromBackup());
    if (backups()) handle('backup:folder', () => backups().openFolder().then(() => true));
    handle('link:openLogs', () => shell.openPath(path.join(userData, 'logs')).then(() => true));
  }

  return { makeService, registerIpc, checkPc, logLine, get service() { return service; }, get cloud() { return cloud; }, get store() { return store; } };
}

module.exports = { createPhoneHost, TEAM_URL };
