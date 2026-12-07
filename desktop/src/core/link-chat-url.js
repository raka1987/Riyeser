// Which riyeser.com pages Riyeser Link Chat for Windows (team-main.js) keeps in its window, and which one is the chat.
// riyeser.com/link/ is the app (riyeser.com/team/, its old address, too). Its Bookings button opens the Bookings web app
// (link/bookings/) in the same window; Link Chat keeps running by the clock, so without going back to the chat when it's
// opened again, every later "open Link Chat" (Central, Start menu, tray) showed Bookings.
const SITE = 'https://riyeser.com';
const TEAM = `${SITE}/link/`;
const parse = (url) => { try { return new URL(url); } catch { return null; } };
/** A page that stays in the Link Chat window (anything else opens in the browser). */
const inApp = (url) => { const u = parse(url); return !!u && u.origin === SITE && (u.pathname.startsWith('/link/') || u.pathname.startsWith('/team/')); };
/** Another web app inside the window (Bookings), not the chat itself. */
const otherApp = (url) => { const u = parse(url); return !!u && inApp(url) && /^\/(?:link|team)\/bookings(?:\/|$)/.test(u.pathname); };
module.exports = { SITE, TEAM, inApp, otherApp };
