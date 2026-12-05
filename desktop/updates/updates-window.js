// The Updates window (As Built's Help menu, Link Chat's and Link Office's tray menus): the same box as the other
// programs' Help → Updates, in a small window of its own (their pages come from riyeser.com, so it can't go in them).
// The accent is the program's own colour (?accent=…).
(function () {
  const a = /[?&]accent=([0-9a-fA-F]{6})\b/.exec(location.search);
  if (a) document.documentElement.style.setProperty('--accent', `#${a[1]}`);
  window.RiyeserUpdates.open({ host: document.getElementById('ru-page'), call: (ch, ...x) => window.api.call(ch, ...x),
    unsaved: () => window.api.call('updates:unsaved').catch(() => null) });
}());
