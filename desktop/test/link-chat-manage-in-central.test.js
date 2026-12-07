'use strict';
// Owner, 7 Dec 2026: the Windows Link Chat app doesn't show the Control centre pages; Management opens Riyeser Central
// at that section (or its download page when Central isn't on the PC). core/open-central.js + team-main.js + Central.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/core/open-central');
const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

test('the page\'s request: only riyeser-central:admin/<plain section> is understood', () => {
  assert.strictEqual(C.sectionFrom('riyeser-central:admin/people'), 'people');
  assert.strictEqual(C.sectionFrom('riyeser-central:admin/overview'), 'overview');
  assert.strictEqual(C.sectionFrom('riyeser-central:admin'), 'overview');
  assert.strictEqual(C.sectionFrom('riyeser-central:admin/..%2F..%2Fx'), 'overview', 'anything odd opens the overview');
  assert.strictEqual(C.sectionFrom('riyeser-central:admin/People Now'), 'overview');
  for (const u of ['https://riyeser.com/link/', 'riyeser-central:other/people', 'file:///c:/x', '', null]) assert.strictEqual(C.sectionFrom(u), null, String(u));
  assert.strictEqual(C.argFor('people'), '--open=admin:people');
  assert.strictEqual(C.argFor('--quit'), '--open=admin:overview');
});

test('Central installed: it starts with --open=admin:<section>, detached; not installed: its download page', () => {
  const calls = [];
  const spawn = (exe, args, o) => { calls.push({ exe, args, o }); return { unref() { calls.push('unref'); } }; };
  assert.strictEqual(C.openCentral('people', { exe: 'C:\\Users\\a\\AppData\\Local\\Programs\\riyeser-central\\Riyeser Central.exe', spawn }), 'opened');
  assert.deepStrictEqual(calls[0].args, ['--open=admin:people']);
  assert.strictEqual(calls[0].o.detached, true); assert.strictEqual(calls[1], 'unref');
  const opened = [];
  assert.strictEqual(C.openCentral('people', { exe: null, spawn: () => assert.fail('nothing to start'), openExternal: (u) => opened.push(u) }), 'download');
  assert.match(opened[0], /^https:\/\/riyeser\.com\/download/);
});

test('the Link Chat window marks itself and hands riyeser-central: requests to Central; Central opens that section', () => {
  const tm = src('team-main.js');
  assert.match(tm, /setUserAgent\(`\$\{win\.webContents\.getUserAgent\(\)\} RiyeserLinkChatApp\/\$\{app\.getVersion\(\)\}`\)/);
  assert.match(tm, /setWindowOpenHandler\(\(\{ url \}\) => \{ if \(!toCentral\(url\) && /);
  assert.match(tm, /if \(!toCentral\(url\) && \/\^https\?:\/i\.test\(url\)\) shell\.openExternal\(url\);/);
  const cm = src('central-main.js');
  const openArg = eval(`(${/const openArg = (\(argv\) => \{[^\n]+\});/.exec(cm)[1]})`);   // eslint-disable-line no-eval
  assert.strictEqual(openArg(['x', '--open=admin:people']), 'admin:people');
  assert.strictEqual(openArg(['--open=company']), 'company');
  for (const bad of ['--open=admin:../x', '--open=admin:', '--open=admin:People', '--open=other']) assert.strictEqual(openArg([bad]), '', bad);
  assert.match(src('renderer/central.js'), /else if \(\/\^admin:\[a-z\]\+\$\/\.test\(String\(v\)\)\) safe\(\(\) => openAdmin\(String\(v\)\.slice\(6\)\)\)/);
});
