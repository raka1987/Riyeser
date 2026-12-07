// Open Riyeser Central's Control centre from another program (owner, 7 Dec 2026: the Windows Link Chat app doesn't show
// the business's management pages any more; Management opens in Central instead).
// The page asks with window.open('riyeser-central:admin/<section>'); the app's window turns that into starting Central
// with --open=admin:<section> (Central's single-instance lock passes it to the running copy, central-main.js openArg),
// or, when Central isn't on this PC, opens its download page.
const path = require('path');
const { centralExe, downloadUrl } = require('./program-updates-client');

const SECTION = /^[a-z]{1,20}$/;

/** 'riyeser-central:admin/people' -> 'people'; 'riyeser-central:admin' -> 'overview'; anything else -> null. */
function sectionFrom(url) {
  const m = /^riyeser-central:admin(?:\/([^/?#]*))?$/.exec(String(url || ''));
  if (!m) return null;
  return SECTION.test(m[1] || '') ? m[1] : 'overview';
}

/** Central's argument for that section (only plain section names ever reach Central). */
const argFor = (sec) => `--open=admin:${SECTION.test(sec || '') ? sec : 'overview'}`;

/** Start (or bring forward) Central on that section. Returns 'opened' or 'download'. */
function openCentral(sec, { exe = centralExe(), spawn = require('child_process').spawn, openExternal } = {}) {
  if (!exe) { if (openExternal) openExternal(downloadUrl('central')); return 'download'; }
  const child = spawn(exe, [argFor(sec)], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) });
  if (child && child.unref) child.unref();
  return 'opened';
}

module.exports = { sectionFrom, argFor, openCentral };
