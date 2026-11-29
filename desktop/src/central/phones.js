// The office phones, run by Riyeser Central (the owner's Phase 2, 29 Nov 2026): on the PC the owner chooses, Central
// runs the same phone engine Riyeser Link Office did (link/host.js), on the same data (%APPDATA%\Riyeser Link Office),
// so Link Office can be uninstalled. Central then stays by the clock while it runs the phones, starts with Windows
// (hidden) and keeps the PC awake, as Link Office did. The phones work while Riyeser Link is on (free trial or paid):
// the engine itself checks, and stops taking new calls when Link has ended (nothing is deleted).
const path = require('path');
const fs = require('fs');
const os = require('os');

const LINK_OFFICE = 'Riyeser Link Office';
const MARKER = 'central-runs-phones.json';   // in Link Office's data folder: "the phones are in Riyeser Central now"

/** The Link Office program on this PC (per-user install), or ''. */
function linkOfficeExe(env = process.env) {
  const base = env.LOCALAPPDATA; if (!base) return '';
  const exe = path.join(base, 'Programs', LINK_OFFICE, `${LINK_OFFICE}.exe`);
  return fs.existsSync(exe) ? exe : '';
}
const phonesData = (appData) => path.join(appData, LINK_OFFICE);
/** Did Riyeser Central take the phones over on this PC? (Link Office reads this at its start and steps aside.) */
function centralRunsPhones(appData) { return fs.existsSync(path.join(phonesData(appData), MARKER)); }

/**
 * createCentralPhones({ app, electron, store, getMainWin, handle, notify, launch, findLinkOffice, showMain, quit })
 *   findLinkOffice(): where Link Office is installed (Central's own program finder), or '';
 *   electron: { BrowserWindow, Tray, Menu, powerSaveBlocker, powerMonitor }; handle(name, fn): Central's IPC wrapper;
 *   launch(exe, args): start another program; notify(title, body).
 */
function createCentralPhones(o) {
  const { app, electron, store } = o;
  const appData = app.getPath('appData');
  const st = { host: null, running: false, win: null, tray: null, blocker: null, timers: [], told: false };
  const wanted = () => !!(store.get('phones', {}) || {}).here;

  function host() {
    if (st.host) return st.host;
    st.host = (o.createHost || require('../link/host').createPhoneHost)({ app, name: 'Riyeser Central', userData: phonesData(appData), getWin: () => st.win,
      onChange: () => { updateTray(); const w = o.getMainWin(); if (w && !w.isDestroyed()) w.webContents.send('phones:changed', true); },
      backups: () => null,
      startWithWindows: { get: () => startsWithWindows(), set: (on) => setStartWithWindows(on) } });
    return st.host;
  }
  const LOGIN = { args: ['--hidden'] };
  const startsWithWindows = () => { try { return !!app.getLoginItemSettings(LOGIN).openAtLogin; } catch { return false; } };
  const setStartWithWindows = (on) => { try { app.setLoginItemSettings({ openAtLogin: !!on, ...LOGIN }); } catch { /* not the installed program */ } };

  /** Ask a running Link Office to quit (its --quit), and wait a moment for the phone ports to be free. */
  async function stopLinkOffice() {
    const exe = (o.findLinkOffice ? o.findLinkOffice() : '') || linkOfficeExe(); if (!exe || !/\.exe$/i.test(exe)) return false;
    try { o.launch(exe, ['--quit']); } catch { return false; }
    await new Promise((r) => setTimeout(r, 4000));
    return true;
  }

  async function start() {
    if (st.running) return status();
    fs.mkdirSync(phonesData(appData), { recursive: true });
    fs.writeFileSync(path.join(phonesData(appData), MARKER), JSON.stringify({ since: new Date().toISOString(), pc: os.hostname() }));
    const h = host();
    const service = h.makeService();
    h.registerIpc();
    st.blocker = electron.powerSaveBlocker.start('prevent-app-suspension');   // keep the PC awake while the phones need it
    await service.start();
    service.watch();
    electron.powerMonitor.on('resume', () => { if (service.watcher) service.watcher.check('resume'); service.checkNetwork('resume').catch(() => null); });
    h.checkPc().catch(() => null);
    st.timers.push(setTimeout(() => service.sync().catch(() => null), 3000));
    h.cloud.start();   // the Phones page on riyeser.com/link; the phones never depend on it
    st.timers.push(setInterval(() => service.sync().catch(() => null), 30 * 60 * 1000));
    st.timers.push(setInterval(() => { service.checkLicence().catch(() => null); service.checkNetwork().catch(() => null); }, 60 * 1000));
    st.timers.push(setInterval(() => h.checkPc().catch(() => null), 30 * 60 * 1000));
    st.running = true;
    createTray();
    return status();
  }
  function stop() {
    for (const t of st.timers) { clearTimeout(t); clearInterval(t); }
    st.timers = [];
    const h = st.host;
    if (h && h.cloud) h.cloud.stop();
    if (h && h.service) h.service.stop();
    if (st.blocker != null && electron.powerSaveBlocker.isStarted(st.blocker)) electron.powerSaveBlocker.stop(st.blocker);
    st.blocker = null; st.running = false;
    if (st.tray) { st.tray.destroy(); st.tray = null; }
  }

  function status() {
    const s = st.running && st.host && st.host.service ? st.host.service.status() : null;
    return { here: wanted(), running: st.running, state: s ? s.state : (wanted() ? 'starting' : 'off'),
      phones: s ? s.counts.phones : 0, onCalls: s ? s.counts.onCalls : 0, found: s ? s.found.length : 0,
      linkOffice: !!((o.findLinkOffice ? o.findLinkOffice() : '') || linkOfficeExe()), pc: os.hostname() };
  }

  function openWindow() {
    if (!st.running) throw new Error('Turn on "Run the office phones on this PC" first.');
    if (st.win && !st.win.isDestroyed()) { st.win.show(); st.win.focus(); return true; }
    st.win = new electron.BrowserWindow({ width: 1100, height: 800, minWidth: 420, minHeight: 520, title: 'Office phones · Riyeser Central',
      icon: path.join(__dirname, '..', 'renderer', process.platform === 'win32' ? 'icon-central.ico' : 'icon-central.png'),
      webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    st.win.removeMenu();
    st.win.loadFile(path.join(__dirname, '..', 'renderer', 'link.html'));   // the same phone screens Link Office had
    st.win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/i.test(url)) require('electron').shell.openExternal(url); return { action: 'deny' }; });
    st.win.webContents.on('will-navigate', (e) => e.preventDefault());
    st.win.on('closed', () => { st.win = null; });
    return true;
  }

  function createTray() {
    if (st.tray || !electron.Tray) return;
    try {
      st.tray = new electron.Tray(path.join(__dirname, '..', 'renderer', 'icon-central.png'));
      st.tray.setContextMenu(electron.Menu.buildFromTemplate([
        { label: 'Open Riyeser Central', click: () => o.showMain() },
        { label: 'Office phones', click: () => openWindow() },
        { type: 'separator' },
        { label: 'Quit Riyeser Central (the office phones stop working)', click: () => o.quit() },
      ]));
      st.tray.on('click', () => o.showMain());
      updateTray();
    } catch { st.tray = null; }
  }
  function updateTray() {
    if (!st.tray) return;
    const s = status();
    st.tray.setToolTip(s.running ? `Riyeser Central · office phones: ${s.phones} phone${s.phones === 1 ? '' : 's'} connected${s.onCalls ? ` · ${s.onCalls} on calls` : ''}` : 'Riyeser Central');
  }

  /** Closing Central's window while it runs the phones: it stays by the clock (told once). */
  function keepRunning() {
    if (!st.running) return false;
    if (!st.told) { st.told = true; o.notify('Riyeser Central', 'Still running by the clock, so the office phones keep working. Quit from the tray icon.'); }
    return true;
  }

  o.handle('phones:state', () => status());
  o.handle('phones:on', async () => {
    store.update('phones', {}, (v) => ({ ...(v || {}), here: true, at: new Date().toISOString() }));
    await stopLinkOffice();          // Link Office steps aside (it won't run the phones again on this PC)
    setStartWithWindows(true);       // so the phones come back after a restart
    return start();
  });
  o.handle('phones:off', () => {
    store.update('phones', {}, (v) => ({ ...(v || {}), here: false }));
    stop();
    try { fs.unlinkSync(path.join(phonesData(appData), MARKER)); } catch { /* not there */ }
    return status();
  });
  o.handle('phones:open', () => openWindow());

  return { start, stop, status, wanted, keepRunning, openWindow, get running() { return st.running; } };
}

module.exports = { createCentralPhones, centralRunsPhones, linkOfficeExe, MARKER, phonesData };
