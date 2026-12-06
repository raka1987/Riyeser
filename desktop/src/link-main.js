// Riyeser Link Office for Windows: the office phone system, on one PC.
// It registers the office's desk phones (and, next, the Riyeser Link app) and connects calls between them on the
// office network. It sits by the clock, starts with Windows and keeps the PC awake while it runs; closing the window
// keeps it running (Quit from the tray icon). Internal calls only: no outside numbers and no emergency calls.
// It works only while Riyeser Link is on (trial or paid); everything is kept on this PC, so it runs with no internet.
const { app, BrowserWindow, Tray, Menu, shell, ipcMain, powerSaveBlocker, powerMonitor, safeStorage, net, Notification, dialog, clipboard } = require('electron');
const { fitWindow } = require('./window-fit');   // open centred and fully on screen
const path = require('path');
const fs = require('fs');
const os = require('os');

const NAME = 'Riyeser Link Office';
const TEAM_URL = 'https://riyeser.com/link/';
app.setName(NAME);
// Its own data folder, %APPDATA%\Riyeser Link Office (Riyeser Central reads the desk phones from it). Never the
// chat app's: that one is called Riyeser Link now, but keeps its data in %APPDATA%\Riyeser Team.
app.setPath('userData', path.join(app.getPath('appData'), NAME));
if (process.platform === 'win32') app.setAppUserModelId('com.riyeser.linkoffice');
const selfTestArg = process.argv.find((a) => a.startsWith('--self-test='));
const quitArg = require('./core/quit-arg');
if (!selfTestArg && !app.requestSingleInstanceLock()) app.quit();
else if (!selfTestArg && quitArg.wantsQuit(process.argv)) app.exit(0);   // asked to quit, and no copy was running

let win = null; let tray = null; let quitting = false; let toldAboutTray = false; let service = null; let store = null;
let blocker = null; let cloud = null; let backups = null;
// the phones' engine and what the window can ask for: the same building block Riyeser Central uses (link/host.js)
const host = require('./link/host').createPhoneHost({ app, name: NAME, userData: app.getPath('userData'), getWin: () => win,
  onChange: () => updateTray(), backups: () => backups, startWithWindows: { get: () => startsWithWindows(), set: (on) => startWithWindows(on) } });
const logLine = (level, text) => host.logLine(level, text);
const checkPc = () => host.checkPc();
function makeService() { service = host.makeService(); store = host.store; cloud = host.cloud; return service; }
// Help → Updates (the version in the top bar, and the tray menu): Riyeser Central installs them (core/program-updates-client.js)
const updates = require('./core/program-updates-client');
const UPDATES = () => ({ id: 'linkoffice', name: NAME, version: app.getVersion(), appData: app.getPath('appData') });
function registerIpc() {
  host.registerIpc();
  const handle = (name, fn) => ipcMain.handle(name, async (_e, ...args) => { try { return { ok: true, data: await fn(...args) }; } catch (e) { return { ok: false, error: e.message }; } });
  updates.register(handle, { ...UPDATES(), shell, windows: () => [], onClosing: () => { quitting = true; app.quit(); } });
}
const startHidden = process.argv.includes('--hidden');
const icon = (file) => path.join(__dirname, 'renderer', file);

// ---------- start with Windows ----------
const LOGIN = { args: ['--hidden'] };
const startWithWindows = (on) => app.setLoginItemSettings({ openAtLogin: on, ...LOGIN });
const startsWithWindows = () => app.getLoginItemSettings(LOGIN).openAtLogin;

// ---------- log file (no passwords are ever written: the engine never logs them) ----------
function createWindow() {
  win = new BrowserWindow({
    ...fitWindow({ width: 1100, height: 800, minWidth: 420, minHeight: 520 }), title: NAME, show: !startHidden,
    icon: icon(process.platform === 'win32' ? 'icon-link.ico' : 'icon-link.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'link.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault(); win.hide();
    if (!toldAboutTray && Notification.isSupported()) {
      toldAboutTray = true;
      new Notification({ title: NAME, body: 'Still running by the clock, so the office phones keep working. Quit from the tray icon.', silent: true }).show();
    }
  });
}
function createTray() {
  tray = new Tray(icon('icon-link.png'));
  tray.setToolTip(NAME);
  const menu = () => Menu.buildFromTemplate([
    { label: `Open ${NAME}`, click: () => { win.show(); win.focus(); } },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: startsWithWindows(), click: (item) => { startWithWindows(item.checked); tray.setContextMenu(menu()); } },
    { type: 'separator' },
    ...backups.menuItems(),   // OWNER-BACKUP
    { type: 'separator' },
    { label: updates.menuLabel(updates.statusNow(UPDATES())), click: () => { win.show(); win.focus(); win.webContents.send('link:updates', true); } },
    { type: 'separator' },
    { label: `Quit ${NAME} (the phones stop working)`, click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  setInterval(() => { if (tray && !tray.isDestroyed()) tray.setContextMenu(menu()); }, 10 * 60 * 1000).unref();
  tray.on('click', () => { if (win.isVisible() && win.isFocused()) win.hide(); else { win.show(); win.focus(); } });
}

// ---------- the engine ----------
function updateTray() {
  if (!tray || !service) return;
  const s = service.status();
  tray.setToolTip(s.state === 'running' ? `${NAME} · ${s.counts.phones} phone${s.counts.phones === 1 ? '' : 's'} connected${s.counts.onCalls ? ` · ${s.counts.onCalls} on calls` : ''}` : `${NAME} · ${s.state === 'waiting-licence' ? 'waiting for Riyeser Link' : 'not running'}`);
  if (s.found.length > service.prevFound && Notification.isSupported()) new Notification({ title: NAME, body: 'New phone found. Open Riyeser Link Office to say who it\'s for.' }).show();
  service.prevFound = s.found.length;
}


// A second copy: brings this one forward, or with --quit (Riyeser Central's "Close them for me") quits this one properly.
app.on('second-instance', (_e, argv) => quitArg.onSecondInstance(argv, { quit: () => { quitting = true; app.quit(); }, show: () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } } }));
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => { if (blocker != null && powerSaveBlocker.isStarted(blocker)) powerSaveBlocker.stop(blocker); if (cloud) cloud.stop(); if (service) service.stop(); });
app.on('window-all-closed', () => { /* stays in the tray */ });

app.whenReady().then(async () => {
  if (selfTestArg) {
    // The Windows build check: SIP and phone set-up on spare ports on this PC only, with throwaway data.
    const { selfTest } = require('./link/selftest');
    const r = await selfTest();
    const firstRun = (() => { try { const { Store } = require('./core/store'); const s = new Store(path.join(app.getPath('userData'), 'data')); if (!s.get('setup', null)) { startWithWindows(true); s.set('setup', { startWithWindows: true, at: new Date().toISOString() }); } return true; } catch { return false; } })();
    fs.writeFileSync(selfTestArg.slice('--self-test='.length), JSON.stringify({ ok: r.sip && r.provisioning && firstRun, name: NAME, version: app.getVersion(), sip: r.sip, provisioning: r.provisioning, loginItem: startsWithWindows(), error: r.error || null }));
    app.exit(0);
    return;
  }
  // OWNER-BACKUP: Documents\Riyeser\Link Office\Backups; a restore asked for before the restart is done before the data opens
  backups = require('./core/backup-ui').backupUi({ app, dialog, shell, name: NAME, win: () => win, beforeRestart: () => { quitting = true; if (service) service.stop(); },
    spec: require('./core/backup-specs').programSpec('linkoffice', { appData: app.getPath('appData') }) });
  await backups.applyPending().catch(() => null);
  // The phones are in Riyeser Central now (it runs them on this PC): Link Office steps aside and can be uninstalled
  if (require('./central/phones').centralRunsPhones(app.getPath('appData'))) {
    startWithWindows(false);
    await dialog.showMessageBox({ type: 'info', buttons: ['OK'], title: NAME, message: 'The office phones now run in Riyeser Central.',
      detail: 'Riyeser Central looks after the desk phones on this PC, with the same people, phones and ring groups. Open them from Riyeser Central → Control centre → Communications. You can uninstall Riyeser Link Office.' });
    app.exit(0);
    return;
  }
  const freshPc = !fs.existsSync(path.join(app.getPath('userData'), 'data', 'setup.json'));
  makeService();
  // First run: start with Windows (it can be switched off from the tray icon or the screen).
  if (!store.get('setup', null)) { startWithWindows(true); store.set('setup', { startWithWindows: true, at: new Date().toISOString() }); }
  blocker = powerSaveBlocker.start('prevent-app-suspension');   // keep the PC awake while the phones need it (no settings are changed)
  registerIpc();
  createWindow();
  createTray();
  await service.start();
  service.watch();   // address changes: checked every few seconds, and at once on Windows' own network-change events
  powerMonitor.on('resume', () => { if (service.watcher) service.watcher.check('resume'); service.checkNetwork('resume').catch(() => null); });
  checkPc().then(() => { if (win && !win.isDestroyed()) win.webContents.send('link:changed', true); });
  setTimeout(() => service.sync().catch(() => null), 3000);
  cloud.start();   // with no internet it just waits; the phones never depend on it
  setInterval(() => service.sync().catch(() => null), 30 * 60 * 1000);
  setInterval(() => { service.checkLicence().catch(() => null); service.checkNetwork().catch(() => null); }, 60 * 1000);
  setInterval(() => checkPc(), 30 * 60 * 1000);
  backups.startDaily();
  if (backups.pendingResult) setTimeout(() => backups.showPendingResult(), 1500);
  else if (freshPc && !startHidden) setTimeout(() => backups.firstRunOffer().catch(() => {}), 1500);   // a new PC: start fresh or restore
});
