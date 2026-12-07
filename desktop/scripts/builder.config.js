// electron-builder settings for the Windows installers, all built from this one code base.
//   DESK_APP=central -> Riyeser Central (the Riyeser home screen)
//   DESK_APP=pdf     -> Riyeser PDF
//   DESK_APP=services -> As Built, formerly Riyeser Services (the riyeser.com/app/ app in its own window)
//   DESK_APP=team    -> Riyeser Link, formerly Riyeser Team (chat and calls: riyeser.com/link in its own window)
//   DESK_APP=linkoffice -> Riyeser Link Office (the office phone system for desk phones)
//   (default)        -> Riyeser Documents (formerly Riyeser Desk Assistant)
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const base = require('../package.json').build;
// package-win.js minifies src/ into build/app-min/src before building; pack that instead of src/ so the installers
// don't carry readable source. A plain `electron-builder` (no mirror) falls back to src/, as before.
const MIN_SRC = path.join(root, 'build', 'app-min', 'src');
const appFiles = fs.existsSync(MIN_SRC)
  ? base.files.map((f) => (f === 'src/**/*' ? { from: 'build/app-min/src', to: 'src' } : f))
  : base.files;
const which = ['pdf', 'central', 'services', 'team', 'linkoffice'].includes(process.env.DESK_APP) ? process.env.DESK_APP : 'assistant';
const pdf = which === 'pdf';
const APPS = {
  // Riyeser Documents was Riyeser Desk Assistant. The name people see (window, shortcuts, Installed apps) and the
  // installer (RiyeserDocuments-Setup) changed; the app id, install folder (desk-assistant, from the package name),
  // program file (Riyeser Desk Assistant.exe) and data folder (%APPDATA%\Desk Assistant, set in main.js) stay the same,
  // so installed copies update in place and older Centrals still find it. package-win.js also leaves a
  // RiyeserDeskAssistant-Setup copy for the old download link and older Centrals. Its own version (1.0.0), so
  // Riyeser PDF keeps the package version.
  assistant: { name: 'Riyeser Documents', appId: 'com.deskassistant.app', ico: 'build/icon.ico', out: 'dist', artifact: 'RiyeserDocuments',
    executableName: 'Riyeser Desk Assistant',
    extraMetadata: { name: 'desk-assistant', version: '1.0.2', productName: 'Riyeser Documents', description: 'Riyeser Documents: scan, file and find the office\'s documents.' } },
  // 0.26.0: its installer adds the "Riyeser PDF" right-click menu for PDFs and pictures (this Windows user only), and
  // the uninstaller removes it (build/pdf/installer.nsh). 0.27.0: Print… (Ctrl+P). Its version is the package's
  // (package.json), written here too so every program's version is in this list; keep the two the same.
  pdf: { name: 'Riyeser PDF', appId: 'com.deskassistant.pdf', ico: 'build/pdf/icon.ico', out: 'dist-pdf', artifact: 'RiyeserPDF',
    include: 'build/pdf/installer.nsh',
    extraMetadata: { main: 'src/pdf-main.js', name: 'desk-pdf', version: '0.27.0' } },
  // build/central/installer.nsh counts installs for the free trial's history (HKCU\Software\Riyeser\Trial, never removed)
  central: { name: 'Riyeser Central', appId: 'com.riyeser.central', ico: 'build/central/icon.ico', out: 'dist-central', artifact: 'RiyeserCentral',
    include: 'build/central/installer.nsh',
    extraMetadata: { main: 'src/central-main.js', name: 'riyeser-central', version: '1.16.1', productName: 'Riyeser Central' } },
  // As Built was called Riyeser Services. Only the name people see changed: the app id, install folder (riyeser-services),
  // program file (Riyeser Services.exe), saved projects and release file (RiyeserServices-Setup.exe) stay the same,
  // so installed copies update in place and keep their projects.
  services: { name: 'As Built', appId: 'com.riyeser.services', ico: 'build/services/icon.ico', out: 'dist-services', artifact: 'RiyeserServices',
    executableName: 'Riyeser Services',
    extraMetadata: { main: 'src/services-main.js', name: 'riyeser-services', version: '1.2.3', productName: 'As Built' } },
  // Riyeser Link was called Riyeser Team. Only the name people see changed (window, tray, shortcuts, Installed apps,
  // Task Manager). The app id, install folder (riyeser-team, from the package name), program file (Riyeser Team.exe),
  // data folder (%APPDATA%\Riyeser Team, set in team-main.js, with the sign-in and chats) stay the same, so installed
  // copies update in place. M3: the installer is RiyeserLink-Setup; package-win.js also leaves a RiyeserTeam-Setup copy
  // so the old download link and older Centrals (which look for RiyeserTeam-Setup.exe) keep working.
  team: { name: 'Riyeser Link Chat', appId: 'com.riyeser.team', ico: 'build/team/icon.ico', out: 'dist-team', artifact: 'RiyeserLink',
    executableName: 'Riyeser Team',
    extraMetadata: { main: 'src/team-main.js', name: 'riyeser-team', version: '1.1.4', productName: 'Riyeser Link Chat' } },
  // Riyeser Link Office installs for the whole PC (one Windows permission prompt) so its installer can add the Windows
  // Firewall rule that lets the office's desk phones reach it (build/link/installer.nsh; removed on uninstall).
  linkoffice: { name: 'Riyeser Link Office', appId: 'com.riyeser.linkoffice', ico: 'build/link/icon.ico', out: 'dist-linkoffice', artifact: 'RiyeserLinkOffice',
    perMachine: true, include: 'build/link/installer.nsh',
    extraMetadata: { main: 'src/link-main.js', name: 'riyeser-linkoffice', version: '1.3.2', productName: 'Riyeser Link Office' } },
};
const a = APPS[which];

module.exports = {
  ...base,
  files: appFiles,
  productName: a.name,
  appId: a.appId,
  ...(a.executableName ? { executableName: a.executableName } : {}),
  // homepage goes into the installer's "URL info" (Installed apps). Set it to riyeser.com so electron-builder never
  // falls back to the code repository's git remote URL (which would put a github.com address in the installer).
  extraMetadata: { homepage: 'https://riyeser.com', ...(a.extraMetadata || {}) },
  directories: { ...base.directories, output: a.out },
  // Riyeser PDF offers itself for .pdf files ("Open with", Default apps)
  ...(pdf ? { fileAssociations: [{ ext: 'pdf', name: 'PDF Document', description: 'PDF document', icon: a.ico, role: 'Editor' }] } : {}),
  // Riyeser Central reads Accounting's books with sql.js (WebAssembly), kept outside the archive.
  // As Built carries its own copy of the app (built by package-win.js into build/services-web).
  ...(which === 'services' ? { extraResources: [{ from: 'build/services-web', to: 'services-web' }] } : {}),
  // Riyeser Link Office can run the Riyeser relay on the head office PC: its files must be real files for that
  ...(which === 'linkoffice' ? { asarUnpack: [...(base.asarUnpack || []), 'src/relay/**'] } : {}),
  // Central: sql.js, and the relay files (Central runs the office phones too: central/phones.js)
  ...(which === 'central' ? { asarUnpack: [...(base.asarUnpack || []), 'node_modules/sql.js/dist/**', 'src/relay/**'] } : {}),
  copyright: 'Riyeser',
  publish: null,
  win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: a.ico, legalTrademarks: a.name },
  nsis: {
    oneClick: true,            // one click: installs for this Windows user, no admin needed (Riyeser Link Office: for the whole PC)
    perMachine: !!a.perMachine,
    ...(a.include ? { include: a.include } : {}),
    createDesktopShortcut: 'always',
    createStartMenuShortcut: true,
    shortcutName: a.name,
    runAfterFinish: true,
    deleteAppDataOnUninstall: false, // keep settings unless the user removes them in the app
    installerIcon: a.ico,
    uninstallerIcon: a.ico,
    uninstallDisplayName: `${a.name} \${version}`,
    artifactName: `${a.artifact}-Setup-\${version}.\${ext}`,
  },
};
