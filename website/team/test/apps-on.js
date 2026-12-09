// No programs and no Link Chat for customers while Riyeser is rebuilt (owner, 9 Dec 2026: team.js APPS_ON / CHAT_ON,
// control-centre.js and HQ's APPS_ON). Tests of those screens switch them back on for every page they open, as
// calls-on.js does for calls: appsOn(await chromium.launch()). Use both for the calls tests: callsOn(appsOn(browser)).
const SWITCH = () => { window.__RIYESER_APPS_ON = true; window.__RIYESER_CHAT_ON = true; window.__RIYESER_OLD_HOME = true; };   // and the home before the customer portal
module.exports = function appsOn(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => { const c = await newContext(...a); await c.addInitScript(SWITCH); return c; };
  browser.newPage = async (...a) => { const c = await browser.newContext(...a); const p = await c.newPage(); p.close = async () => c.close(); return p; };
  return browser;
};
