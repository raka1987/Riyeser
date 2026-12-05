'use strict';
// Every Riyeser window opens centred and fully on screen.
// The programs ask for a comfortable size (e.g. 1360 x 860), but on a laptop, or a PC with display scaling at
// 125% or 150%, the usable screen is often smaller than that (1920 x 1080 at 150% is only 1280 x 680 above the
// taskbar). Windows then can't centre the window and puts it top-left with the bottom off the screen, so people
// had to drag it into place every time. Here the size is shrunk to fit the screen the mouse is on and the window
// is centred on it. A size and place the person chose before (As Built remembers it) is kept if it is still
// fully on one of the screens.

const MARGIN = 0.94;   // leave a little of the desktop showing around the window

// want: { width, height, minWidth?, minHeight? }; area: { x, y, width, height } (a screen's work area)
// saved: { x, y, width, height } or nothing; areas: every screen's work area (to check the saved place)
function fitBounds(want, area, saved, areas) {
  const inside = (b, a) => b.x >= a.x && b.y >= a.y && b.x + b.width <= a.x + a.width && b.y + b.height <= a.y + a.height;
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) && saved.width > 0 && saved.height > 0
      && (areas || [area]).some((a) => inside(saved, a))) {
    return { x: saved.x, y: saved.y, width: saved.width, height: saved.height };
  }
  const maxW = Math.floor(area.width * MARGIN), maxH = Math.floor(area.height * MARGIN);
  const w = Math.max(Math.min(want.width, maxW), Math.min(want.minWidth || 0, area.width));
  const h = Math.max(Math.min(want.height, maxH), Math.min(want.minHeight || 0, area.height));
  return { x: area.x + Math.round((area.width - w) / 2), y: area.y + Math.round((area.height - h) / 2), width: w, height: h };
}

// The options to spread into new BrowserWindow({...}): width, height, x, y, and min sizes no bigger than the screen.
function fitWindow(want, saved) {
  try {
    const { screen } = require('electron');
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) || screen.getPrimaryDisplay();
    const area = display.workArea;
    const b = fitBounds(want, area, saved, screen.getAllDisplays().map((d) => d.workArea));
    const out = { ...b };
    if (want.minWidth) out.minWidth = Math.min(want.minWidth, area.width);
    if (want.minHeight) out.minHeight = Math.min(want.minHeight, area.height);
    return out;
  } catch {
    // no screen information (shouldn't happen once the app is ready): the asked-for size, centred by Windows
    return { width: want.width, height: want.height, center: true, ...(want.minWidth ? { minWidth: want.minWidth } : {}), ...(want.minHeight ? { minHeight: want.minHeight } : {}) };
  }
}

module.exports = { fitBounds, fitWindow };
