'use strict';
// Owner, 7 Dec 2026: "Opening Riyeser Link Chat opens Bookings." Link Chat's Bookings button loads the Bookings web app in
// the Link Chat window, and Link Chat stays running by the clock, so opening it again showed Bookings. Now opening it
// (a second copy started by Central or the Start menu, or the tray's Open) goes back to the chat.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const L = require('../src/core/link-chat-url');

test('the chat and Bookings stay in the window; Bookings is another app, not the chat', () => {
  assert.ok(L.inApp('https://riyeser.com/link/'));
  assert.ok(L.inApp('https://riyeser.com/link/bookings/#overview'));
  assert.ok(L.inApp('https://riyeser.com/team/?chat'));
  assert.ok(!L.inApp('https://example.com/link/'));
  assert.ok(L.otherApp('https://riyeser.com/link/bookings/'));
  assert.ok(L.otherApp('https://riyeser.com/link/bookings/#new?d=2026-12-07'));
  assert.ok(L.otherApp('https://riyeser.com/team/bookings'));
  assert.ok(!L.otherApp('https://riyeser.com/link/'));
  assert.ok(!L.otherApp('https://riyeser.com/link/?next=bookings'));
  assert.ok(!L.otherApp('https://riyeser.com/link/#bookings-chat'));
  assert.ok(!L.otherApp('data:text/html,offline'));
});

test('opening Link Chat again brings back the chat, not Bookings', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'team-main.js'), 'utf8');
  assert.match(src, /require\('\.\/core\/link-chat-url'\)/);
  // one way to bring the window forward, used by the second copy and both tray actions
  const show = /function showChat\(\) \{([\s\S]*?)\n\}/.exec(src);
  assert.ok(show, 'showChat()');
  assert.match(show[1], /otherApp\(win\.webContents\.getURL\(\)\)[\s\S]*loadURL\(TEAM\)/);
  assert.match(src, /'second-instance'[\s\S]*show: showChat/);
  assert.match(src, /label: `Open \$\{NAME\}`, click: showChat/);
  assert.match(src, /tray\.on\('click', \(\) => \{ if \(win\.isVisible\(\) && win\.isFocused\(\)\) win\.hide\(\); else showChat\(\); \}\)/);
});
