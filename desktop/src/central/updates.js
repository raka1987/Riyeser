// Update checks for Riyeser Central: compares the versions installed on this PC with the latest public release
// (made by the "Publish Riyeser release" button) and installs newer ones in the background.
// Releases are published in the public downloads repository (docs/GOING-PRIVATE.md on main): the one place to change
// its name. OLD_REPO is the code repository, where releases were published before: asked only when the downloads
// repository has none yet (404 or an empty list), so Central works before and after the switch.
const DOWNLOADS_REPO = 'raka1987/riyeser-downloads';
const OLD_REPO = 'raka1987/Riyeser';
const api = (repo) => `https://api.github.com/repos/${repo}/releases`;
const RELEASE_API = `${api(DOWNLOADS_REPO)}/latest`;
// Admin panel → Updates → channel: "Early access" also takes a release marked pre-release (the newest of the list).
const RELEASES_API = `${api(DOWNLOADS_REPO)}?per_page=15`;
const OLD_RELEASE_API = `${api(OLD_REPO)}/latest`;
const OLD_RELEASES_API = `${api(OLD_REPO)}?per_page=15`;
const CHANNELS = ['stable', 'early'];
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const ALLOWED_DOWNLOAD = new RegExp(`^https://(github\\.com/(${esc(DOWNLOADS_REPO)}|${esc(OLD_REPO)})/releases/download/|objects\\.githubusercontent\\.com/|release-assets\\.githubusercontent\\.com/)`, 'i');

/** Where a channel's release is looked up, in order: the downloads repository, then the old code repository. */
function releaseApis(channel = 'stable') {
  return channel === 'early' ? [RELEASES_API, OLD_RELEASES_API] : [RELEASE_API, OLD_RELEASE_API];
}

/**
 * The release a channel follows. get(url) answers like fetch ({ ok, status, json() }). The downloads repository first;
 * the old code repository only when that has no release yet (404, no release in the list, or a release with no
 * installers in it, e.g. one made by hand before its files were uploaded). If neither answers, the first error is
 * given. -> the release, or null when no release is published anywhere.
 */
async function findRelease(channel, get) {
  let firstError = null;
  for (const url of releaseApis(channel)) {
    let res;
    try { res = await get(url); } catch (e) { firstError = firstError || e; continue; }
    if (res.status === 404) continue;
    if (!res.ok) { firstError = firstError || new Error(`Couldn't check for updates (${res.status}). Try again later.`); continue; }
    const release = channel === 'early' ? pickRelease(await res.json(), 'early') : await res.json();
    if (release && release.tag_name && (release.assets || []).some((a) => /-Setup\.exe$/i.test(a.name || ''))) return release;
  }
  if (firstError) throw firstError;
  return null;
}
// Each program: its name in Windows' installed-apps list, the release file, and how to install it silently.
const PRODUCTS = [
  { id: 'central', display: 'Riyeser Central', also: ['Riyser Central'], asset: 'RiyeserCentral-Setup.exe', oldAsset: 'RiyserCentral-Setup.exe', args: ['/S', '--updated'], self: true },
  // Riyeser Documents was Riyeser Desk Assistant (same app): Windows lists it under either name. Its release file is
  // RiyeserDocuments-Setup.exe; releases also keep RiyeserDeskAssistant-Setup.exe (old download links and older Centrals).
  { id: 'desk', display: 'Riyeser Documents', also: ['Riyeser Desk Assistant'], asset: 'RiyeserDocuments-Setup.exe', oldAsset: 'RiyeserDeskAssistant-Setup.exe', args: ['/S'] },
  { id: 'pdf', display: 'Riyeser PDF', asset: 'RiyeserPDF-Setup.exe', oldAsset: 'RiyserPDF-Setup.exe', args: ['/S'] },
  // The old "Riyser" hub (Riyser 1.x) counts as Payroll, so Central offers to replace it with Riyeser Payroll.
  { id: 'payroll', display: 'Riyeser Payroll', alsoRe: /^Riyser\s+\d/i, asset: 'RiyeserPayroll-Setup.exe', args: ['/S'] },
  { id: 'services', display: 'As Built', also: ['Riyeser Services'], asset: 'RiyeserServices-Setup.exe', args: ['/S'] },
  // Two separate apps. The old single "Riyeser Accounting 1.x" counts as Plus, so it updates to Accounting Plus.
  { id: 'accounting-basics', display: 'Riyeser Accounting Basics', asset: 'RiyeserAccountingBasics-Setup.exe', args: ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS'] },
  // The till on its own (installs next to Accounting).
  { id: 'pos', display: 'Riyeser POS', asset: 'RiyeserPOS-Setup.exe', args: ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS'] },
  // Riyeser Link was called Riyeser Team (same app): Windows lists it under either name. M3: its release file is
  // RiyeserLink-Setup.exe; releases also keep RiyeserTeam-Setup.exe (the old download links and older Centrals).
  { id: 'team', display: 'Riyeser Link Chat', also: ['Riyeser Link', 'Riyeser Team'], asset: 'RiyeserLink-Setup.exe', oldAsset: 'RiyeserTeam-Setup.exe', args: ['/S'] },
  // Installs for the whole PC (perMachine), so Windows asks for permission when it installs or updates (for its firewall
  // rule). elevate: Central starts its installer through the Windows permission prompt (install-run.js); started like
  // the others, Windows refuses it ("spawn EACCES", error 740) without ever showing the prompt.
  { id: 'linkoffice', display: 'Riyeser Link Office', asset: 'RiyeserLinkOffice-Setup.exe', args: ['/S'], elevate: true },
  { id: 'invoices', display: 'Riyeser Invoices', asset: 'RiyeserInvoices-Setup.exe', args: ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS'] },
  { id: 'bookings', display: 'Riyeser Bookings', asset: 'RiyeserBookings-Setup.exe', args: ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS'] },
  // Riyeser Estimate (measure and quote) installs next to Accounting, like Invoices and Bookings.
  { id: 'estimate', display: 'Riyeser Estimate', asset: 'RiyeserEstimate-Setup.exe', args: ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS'] },
  { id: 'accounting', display: 'Riyeser Accounting Plus', alsoRe: /^Riyeser Accounting\s+\d/i, asset: 'RiyeserAccountingPlus-Setup.exe', oldAsset: 'RiyeserAccounting-Setup.exe', args: ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS'] },
];

/** "1.10.0" > "1.9.2" */
function newer(a, b) {
  const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
  return false;
}

/** Latest versions from the release: a versions.json file if the release has one, else the "In this release" list. */
function latestFromRelease(release, versionsJson = null) {
  const out = {};
  for (const p of PRODUCTS) {
    const asset = (release.assets || []).find((a) => a.name === p.asset) || (release.assets || []).find((a) => p.oldAsset && a.name === p.oldAsset);
    let version = versionsJson && versionsJson[p.id];
    // "What's new" in one line (Help → Updates in each program): versions.json's notes, else the rest of the release
    // notes' line ("- Riyeser POS 2.15.0: Faster end of day")
    let notes = versionsJson && versionsJson.notes && typeof versionsJson.notes[p.id] === 'string' ? versionsJson.notes[p.id] : '';
    const names = [p.display, ...(p.also || [])].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const m = String(release.body || '').match(new RegExp(`^\\s*[-*]\\s*(?:${names})\\s+v?(\\d+(?:\\.\\d+){1,3})[ \\t]*(?:[:\\u2013\\u2014·-][ \\t]*([^\\r\\n]+))?`, 'mi'));
    if (!version) version = m ? m[1] : null;
    if (!notes && m && m[2] && m[1] === version) notes = m[2];
    notes = String(notes || '').replace(/[*_`#]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 160);
    // digest: the SHA-256 GitHub publishes for the file ("sha256:…"), checked after downloading (S58)
    if (asset && version && ALLOWED_DOWNLOAD.test(asset.browser_download_url)) out[p.id] = { version, url: asset.browser_download_url, size: asset.size, name: asset.name, digest: asset.digest || null, ...(notes ? { notes } : {}) };
  }
  const sig = (release.assets || []).find((a) => a.name === 'installers.sig.json' && ALLOWED_DOWNLOAD.test(a.browser_download_url));
  return { tag: release.tag_name, name: release.name, published: release.published_at, products: out, manifestUrl: sig ? sig.browser_download_url : null };
}

/** The release a channel follows from GitHub's list: stable = the newest that isn't a pre-release; early = the newest. */
function pickRelease(list, channel = 'stable') {
  const ok = (Array.isArray(list) ? list : []).filter((r) => r && !r.draft && (channel === 'early' || !r.prerelease));
  return ok.sort((a, b) => String(b.published_at || '').localeCompare(String(a.published_at || '')))[0] || null;
}

/**
 * How Windows uninstalls a program, from the same `reg query … /s` text: { name, command, quiet } or null.
 * quiet is QuietUninstallString when the installer wrote one. The program that matches is found the same way as
 * installedFromRegistry (the longest name), so "Riyeser Link Office" is never taken for "Riyeser Link".
 */
function uninstallFromRegistry(text, id) {
  let best = null; let bestLen = -1;
  for (const block of String(text || '').split(/\r?\n(?=HKEY_)/)) {
    const name = (block.match(/^\s*DisplayName\s+REG_SZ\s+(.+?)\s*$/mi) || [])[1];
    const cmd = (block.match(/^\s*UninstallString\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/mi) || [])[1];
    const quiet = (block.match(/^\s*QuietUninstallString\s+REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/mi) || [])[1];
    if (!name || !cmd) continue;
    let who = null; let len = -1;
    for (const q of PRODUCTS) {
      const l = Math.max(-1, ...[q.display, ...(q.also || [])].filter((n) => name.toLowerCase().startsWith(n.toLowerCase())).map((n) => n.length));
      const hit = l >= 0 ? l : (q.alsoRe && q.alsoRe.test(name) ? 0 : -1);
      if (hit > len) { len = hit; who = q; }
    }
    if (who && who.id === id && len > bestLen) { best = { name, command: cmd, quiet: quiet || null }; bestLen = len; }
  }
  return best;
}

/** Installed versions from `reg query HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall /s` output. */
function installedFromRegistry(text) {
  const out = {};
  for (const block of String(text || '').split(/\r?\n(?=HKEY_)/)) {
    const name = (block.match(/^\s*DisplayName\s+REG_SZ\s+(.+?)\s*$/mi) || [])[1];
    const ver = (block.match(/^\s*DisplayVersion\s+REG_SZ\s+(.+?)\s*$/mi) || [])[1];
    if (!name) continue;
    // The program whose name matches the longest part of the listed name ("Riyeser Link Office 1.0" is Link Office, not Link).
    let p = null; let best = -1;
    for (const q of PRODUCTS) {
      const len = Math.max(-1, ...[q.display, ...(q.also || [])].filter((n) => name.toLowerCase().startsWith(n.toLowerCase())).map((n) => n.length));
      const hit = len >= 0 ? len : (q.alsoRe && q.alsoRe.test(name) ? 0 : -1);
      if (hit > best) { best = hit; p = q; }
    }
    if (p) {
      const v = ver || (name.match(/(\d+(?:\.\d+){1,3})\s*$/) || [])[1] || null;
      // An old copy can still be listed next to the new one (e.g. the old "Riyser" hub next to Riyeser Payroll): keep the newest.
      if (!(p.id in out) || (v && (!out[p.id] || newer(v, out[p.id])))) out[p.id] = v;
    }
  }
  return out;
}

/** The version in a program file's name: "RiyeserPayroll-Portable-2.2.3.exe" -> "2.2.3" (null when there's none). */
function versionInFileName(file) {
  const base = String(file || '').split(/[\\/]/).pop();
  return (base.match(/[-_ ]v?(\d+(?:\.\d+){1,3})(?:\.exe)?$/i) || [])[1] || null;
}

/**
 * Add the programs Central found on this PC the way its home screen does (the usual install folders, a desktop or
 * Start menu shortcut, a place picked with Locate…, a portable copy) that Windows' installed-apps list doesn't have.
 * installed: from installedFromRegistry; found: { id: { exe, version } }. The registry's version wins when it has one.
 */
function withFoundPrograms(installed, found) {
  const out = { ...(installed || {}) };
  for (const [id, f] of Object.entries(found || {})) {
    if (id in out || !f || !f.exe) continue;
    out[id] = (f.version && String(f.version)) || versionInFileName(f.exe) || null;
  }
  return out;
}

/** The newest portable copy in some folders (e.g. RiyeserPayroll-Portable-2.2.3.exe on the desktop or in Downloads). */
function findPortable(dirs, pattern, readdir) {
  let best = null; let bestV = null;
  for (const dir of dirs || []) {
    let names = [];
    try { names = readdir(dir) || []; } catch { continue; }
    for (const n of names) {
      if (!pattern.test(n)) continue;
      const v = versionInFileName(n);
      if (!best || (v && (!bestV || newer(v, bestV)))) { best = `${dir}${/[\\/]$/.test(dir) ? '' : (dir.includes('\\') ? '\\' : '/')}${n}`; bestV = v; }
    }
  }
  return best;
}

/** Which installed programs have a newer version. ownVersion: this Central's version. */
function availableUpdates(installed, latest) {
  return PRODUCTS.filter((p) => installed[p.id] && latest.products[p.id] && newer(latest.products[p.id].version, installed[p.id]))
    .map((p) => ({ id: p.id, name: p.display, from: installed[p.id], to: latest.products[p.id].version, url: latest.products[p.id].url, size: latest.products[p.id].size, self: !!p.self, args: p.args, elevate: !!p.elevate,
      file: latest.products[p.id].name || p.asset, digest: latest.products[p.id].digest || null }));
}

module.exports = { DOWNLOADS_REPO, OLD_REPO, RELEASE_API, RELEASES_API, OLD_RELEASE_API, OLD_RELEASES_API, releaseApis, findRelease, CHANNELS, pickRelease, uninstallFromRegistry, PRODUCTS, newer, latestFromRelease, installedFromRegistry, availableUpdates, ALLOWED_DOWNLOAD,
  versionInFileName, withFoundPrograms, findPortable };
