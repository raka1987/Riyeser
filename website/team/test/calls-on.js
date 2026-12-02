// Calls, desk phones and Link Office are off for customers while Link Office is redesigned (owner, 3 Dec 2026).
// Tests of the calls code switch them back on for every page they open: callsOn(await chromium.launch()).
const SWITCH = () => { window.__RIYESER_CALLS_ON = true; };
module.exports = function callsOn(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => { const c = await newContext(...a); await c.addInitScript(SWITCH); return c; };
  browser.newPage = async (...a) => { const c = await browser.newContext(...a); const p = await c.newPage(); p.close = async () => c.close(); return p; };
  return browser;
};
