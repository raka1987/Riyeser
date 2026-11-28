// Admin → Updates draws "When to install updates" with autoHtml(). A merge once lost the function (and its
// WHEN/DAYS/progName helpers) while renderAdminSection still called it, so the Updates section failed to draw.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'central.js'), 'utf8');

test('every helper the Admin Updates section calls is defined in central.js', () => {
  for (const name of ['autoHtml', 'progName', 'WHEN', 'DAYS']) {
    if (!new RegExp(`\\b${name}\\b`).test(src)) continue;
    assert.match(src, new RegExp(`(function ${name}\\b|const ${name}\\s*=)`), `${name} is used but not defined`);
  }
  assert.match(src, /autoHtml\(au\)/);
});

test('autoHtml draws the three choices and work hours', () => {
  const start = src.indexOf('const progName = ');
  const end = src.indexOf('async function renderAdminSection');
  const esc = (s) => String(s);
  const who = () => ({ who: 'owner' });
  const NAMES = () => ({});
  const L9 = { autoLine: () => 'last' };
  // eslint-disable-next-line no-new-func
  const autoHtml = new Function('esc', 'who', 'NAMES', 'L9', `${src.slice(start, end)}; return autoHtml;`)(esc, who, NAMES, L9);
  const html = autoHtml({ mode: 'outside', ready: [{ id: 'pos' }] });
  for (const t of ['Outside work hours', 'Only when I approve', 'As soon as possible', 'Work hours on this PC', '1 update ready', 'Install now']) assert.ok(html.includes(t), t);
});
