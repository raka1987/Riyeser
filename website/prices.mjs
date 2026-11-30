// Riyeser prices (pricing v2): US dollars a month, per business (not per person). Change them here and every page follows.
// Each paid program includes 3 users; each extra user is US$7 a month for that program. POS has unlimited cashiers
// instead: 2 registers (tills) included, US$15 a month for each extra one; multi-branch is coming soon. Yearly = 10 months (2 months free).
// The database keeps the same list in riyeser_price() and riyeser_plan() (website/team/team-chat.sql) for billing and
// HQ's estimates, and team.js / hq.js have the same numbers: change them all.
export const PRICE = {
  // Pro Tools: US$10 a month each
  invoices: 10,   // Invoices (businesses that used it free before keep it free)
  basic: 10,      // Accounting Basics
  estimate: 10,   // Riyeser Estimate: free for 90 days from first use, then this; not part of any bundle
  pdf: 10,        // Riyeser PDF (businesses that used it free before keep it free)
  documents: 10,  // Riyeser Documents (businesses that used it free before keep it free)
  as_built: 10,
  // Business Suite: US$20 a month each
  plus: 20,       // Accounting Plus (includes everything in Basics; never charged with Basics)
  bookings: 20,   // 3 staff calendars included
  calls: 20,      // Riyeser Link: chat, calls, desk phones, Riyeser Link Office, 20 GB of chat files (module id 'calls')
  payroll: 20,    // 3 office users included (who run pay or approve timesheets); unlimited employees
  pos: 20,        // 2 registers (tills) included, unlimited cashiers
  users_included: 3,
  extra_user: 7,
  tills_included: 2,
  extra_till: 15,
  extra_company: 10,
};
// Launch offer: 50% off each program, bundle, extra user and till for the first 6 months after the 90-day free trial,
// for every business (replaced the early bird offer on 30 Nov 2026). Extra companies in Accounting stay full price.
export const OFFER = { percent: 50, months: 6 };
// What each collection costs, for the collection pages and the pricing page.
export const COLLECTION_PRICE = { free: 0, pro: 10, business: 20 };
// The paid programs, in the order they're listed: [module id, name].
export const PAID = [['invoices', 'Invoices'], ['basic', 'Accounting Basics'], ['plus', 'Accounting Plus'], ['bookings', 'Bookings'], ['calls', 'Riyeser Link'], ['payroll', 'Payroll'], ['pos', 'POS'], ['as_built', 'As Built'], ['estimate', 'Riyeser Estimate'], ['pdf', 'PDF'], ['documents', 'Documents']];
export const LOWEST = Math.min(...PAID.map(([m]) => PRICE[m]));
// Bundles: one price for the programs together. Each program in a bundle still includes 3 users (extra users US$7,
// extra tills US$15). Billing picks the bundle by itself when the programs chosen contain one.
export const BUNDLES = []; // no bundles for now (1 Dec 2026): every program is priced on its own
/** What a bundle's programs cost one by one. */
export const separately = (b) => b.mods.reduce((n, m) => n + PRICE[m], 0);
// Riyeser Link file storage per business, in GB (space for files shared in chat; not hosting).
export const STORAGE_GB = { link: 20 };
/** 25 -> "US$25", 12.5 -> "US$12.50" */
export const usd = (n) => `US$${n % 1 ? n.toFixed(2) : n}`;

/** Accounting Basics and Plus include everything in Invoices, and Plus includes Basics: only the biggest is charged.
 *  A plan's monthly price at list prices, the same sums as riyeser_plan() in the database.
 *  P = PRICE, B = BUNDLES, mods = module ids, users = {module: users} (missing: 3), tills = POS tills.
 *  Returns { mods, bundle, lines: [{ name, mods, price, extraUsers, extraTills, monthly }], total }.
 *  Written without anything from outside it, so the website's calculator can carry a copy of it. */
export function planPrice(P, B, mods, users, tills) {
  var ORDER = ['invoices', 'basic', 'plus', 'bookings', 'calls', 'payroll', 'pos', 'as_built', 'estimate', 'pdf', 'documents'];
  var m = ORDER.filter(function (x) { return mods.indexOf(x) >= 0 && !(x === 'basic' && mods.indexOf('plus') >= 0) && !(x === 'invoices' && (mods.indexOf('basic') >= 0 || mods.indexOf('plus') >= 0)); });
  var u = function (x) { var n = users && users[x] != null ? Math.round(Number(users[x])) : P.users_included; return Math.max(1, isFinite(n) ? n : P.users_included); };
  var t = Math.max(1, Math.round(Number(tills) || 1));
  var best = null, save = 0;
  B.forEach(function (b) {
    if (!b.mods.every(function (x) { return m.indexOf(x) >= 0; })) return;
    var s = b.mods.reduce(function (n, x) { return n + P[x]; }, 0) - b.price;
    if (s > save) { save = s; best = b; }
  });
  var lines = [], total = 0;
  var extras = function (list) {
    var eu = 0, et = 0;
    list.forEach(function (x) { if (x === 'pos') et = Math.max(0, t - P.tills_included); else eu += Math.max(0, u(x) - P.users_included); });
    return [eu, Math.max(0, et)];
  };
  if (best) {
    var e = extras(best.mods), v = best.price + e[0] * P.extra_user + e[1] * P.extra_till;
    lines.push({ bundle: best.id, name: best.name + ' bundle', mods: best.mods.slice(), price: best.price, extraUsers: e[0], extraTills: e[1], monthly: v });
    total += v;
  }
  m.filter(function (x) { return !best || best.mods.indexOf(x) < 0; }).forEach(function (x) {
    var e2 = extras([x]), v2 = P[x] + e2[0] * P.extra_user + e2[1] * P.extra_till;
    lines.push({ module: x, mods: [x], price: P[x], extraUsers: e2[0], extraTills: e2[1], monthly: v2 });
    total += v2;
  });
  return { mods: m, bundle: best ? best.id : null, saves: save, lines: lines, total: total };
}
