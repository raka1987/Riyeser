'use strict';
// Windows open centred and fully on screen, even on small or scaled screens (src/window-fit.js).
const test = require('node:test');
const assert = require('node:assert');
const { fitBounds } = require('../src/window-fit');

const bigScreen = { x: 0, y: 0, width: 2560, height: 1400 };
const laptop150 = { x: 0, y: 0, width: 1280, height: 680 };   // 1920 x 1080 at 150%, above the taskbar

test('a big screen gets the asked-for size, centred', () => {
  const b = fitBounds({ width: 1360, height: 860 }, bigScreen);
  assert.deepStrictEqual(b, { x: 600, y: 270, width: 1360, height: 860 });
});

test('a small or scaled screen: shrunk to fit, centred, nothing off the screen', () => {
  const b = fitBounds({ width: 1360, height: 860, minWidth: 360, minHeight: 560 }, laptop150);
  assert.ok(b.width <= laptop150.width && b.height <= laptop150.height);
  assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= 1280 && b.y + b.height <= 680);
  assert.strictEqual(b.x, Math.round((1280 - b.width) / 2));
  assert.strictEqual(b.y, Math.round((680 - b.height) / 2));
});

test('a second screen to the left: centred on that screen', () => {
  const left = { x: -1920, y: 0, width: 1920, height: 1040 };
  const b = fitBounds({ width: 1280, height: 860 }, left);
  assert.strictEqual(b.x, -1920 + 320);
  assert.strictEqual(b.y, 90);
});

test('a remembered place is kept while it is fully on a screen, and ignored when it is not', () => {
  const saved = { x: 100, y: 50, width: 1000, height: 600 };
  assert.deepStrictEqual(fitBounds({ width: 1360, height: 880 }, laptop150, saved, [laptop150]), saved);
  const gone = { x: 2000, y: 50, width: 1000, height: 600 };   // was on a screen that's now unplugged
  const b = fitBounds({ width: 1360, height: 880 }, laptop150, gone, [laptop150]);
  assert.ok(b.x >= 0 && b.x + b.width <= 1280);
});

test('every program window uses it', () => {
  const fs = require('node:fs'); const path = require('node:path');
  for (const f of ['central-main.js', 'services-main.js', 'team-main.js', 'link-main.js', 'main.js', 'pdf-ipc.js']) {
    const s = fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
    assert.match(s, /fitWindow\(/, f);
    assert.doesNotMatch(s, /new BrowserWindow\(\{\s*width: 1[0-9]{3}/, f + ' opens a big window without fitting it');
  }
});
