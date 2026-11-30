// Riyeser prices (pricing v2): US dollars a month, per business (not per person). Change them here and every page follows.
// Each paid program includes 3 users; each extra user is US$7 a month for that program. POS has unlimited cashiers
// instead: 1 till included, US$15 a month for each extra till. Yearly = 10 months (2 months free).
// The database keeps the same list in riyeser_price() and riyeser_plan() (website/team/team-chat.sql) for billing and
// HQ's estimates, and team.js / hq.js have the same numbers: change them all.
export const PRICE = {
  // Pro Tools: US$10 a month each
  invoices: 10,   // Invoices (businesses that used it free before keep it free)
  basic: 10,      // Accounting Basics
  estimate: 10,   // Riyeser Estimate: free for 90 days from first use, then this; not part of any bundle
  pdf: 10,        // Riyeser PDF (businesses that used it free before keep it free)
  as_built: 10,
  // Business Suite: US$20 a month each
  plus: 20,       // Accounting Plus (includes everything in Basics; never charged with Basics)
  bookings: 20,   // 3 staff calendars included
  calls: 20,      // Riyeser Link: chat, calls, desk phones, Riyeser Link Office, 20 GB of chat files (module id 'calls')
  payroll: 20,    // 3 office users included (who run pay or approve timesheets); unlimited employees
  pos: 20,        // 1 till included, unlimited cashiers
  // Riyeser Pro Tools: 10 separate Windows programs (licence modules pro_*), US$10 a month each with 3 users included,
  // US$3 a month for each extra user, monthly or yearly (10 months for 12), never in a bundle and not part of the launch offer.
  pro_assets: 10, pro_desk: 10, pro_sign: 10, pro_inspect: 10, pro_vault: 10,
  pro_reports: 10, pro_fleet: 10, pro_compliance: 10, pro_automate: 10, pro_draw: 10,
  extra_user_pro: 3,
  users_included: 3,
  extra_user: 7,
  tills_included: 1,
  extra_till: 15,
  extra_company: 10,
};
// Launch offer: 50% off each program, bundle, extra user and till for the first 6 months after the 90-day free trial,
// for every business (replaced the early bird offer on 30 Nov 2026). Extra companies in Accounting stay full price.
export const OFFER = { percent: 50, months: 6 };
// What each collection costs, for the collection pages and the pricing page.
export const COLLECTION_PRICE = { free: 0, pro: 10, business: 20 };
// The paid programs, in the order they're listed: [module id, name].
export const PAID = [['invoices', 'Invoices'], ['basic', 'Accounting Basics'], ['plus', 'Accounting Plus'], ['bookings', 'Bookings'], ['calls', 'Riyeser Link'], ['payroll', 'Payroll'], ['pos', 'POS'], ['as_built', 'As Built'], ['estimate', 'Riyeser Estimate'], ['pdf', 'PDF']];
// The 10 Pro Tools programs: [module id, name]. Extra users PRICE.extra_user_pro.
export const PRO_TOOLS = [['pro_assets', 'Assets'], ['pro_desk', 'Desk'], ['pro_sign', 'Sign'], ['pro_inspect', 'Inspect'], ['pro_vault', 'Vault'], ['pro_reports', 'Reports'], ['pro_fleet', 'Fleet'], ['pro_compliance', 'Compliance'], ['pro_automate', 'Automate'], ['pro_draw', 'Draw']];
export const isProTool = (m) => /^pro_/.test(m);
export const extraUserPrice = (P, m) => (/^pro_/.test(m) ? P.extra_user_pro : P.extra_user);
export const LOWEST = Math.min(...PAID.map(([m]) => PRICE[m]));
// Bundles: one price for the programs together. Each program in a bundle still includes 3 users (extra users US$7,
// extra tills US$15). Billing picks the bundle by itself when the programs chosen contain one.
export const BUNDLES = [
  { id: 'business', name: 'Business', mods: ['plus', 'bookings', 'calls', 'payroll', 'pos'], price: 99, who: 'Books, bookings, pay, the till and Riyeser Link', popular: true },
];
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
  var ORDER = ['invoices', 'basic', 'plus', 'bookings', 'calls', 'payroll', 'pos', 'as_built', 'estimate', 'pdf', 'pro_assets', 'pro_desk', 'pro_sign', 'pro_inspect', 'pro_vault', 'pro_reports', 'pro_fleet', 'pro_compliance', 'pro_automate', 'pro_draw'];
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
    list.forEach(function (x) { if (x === 'pos') et = t - P.tills_included; else eu += Math.max(0, u(x) - P.users_included); });
    return [eu, Math.max(0, et)];
  };
  if (best) {
    var e = extras(best.mods), v = best.price + e[0] * P.extra_user + e[1] * P.extra_till;
    lines.push({ bundle: best.id, name: best.name + ' bundle', mods: best.mods.slice(), price: best.price, extraUsers: e[0], extraTills: e[1], monthly: v });
    total += v;
  }
  m.filter(function (x) { return !best || best.mods.indexOf(x) < 0; }).forEach(function (x) {
    var e2 = extras([x]), v2 = P[x] + e2[0] * (/^pro_/.test(x) ? P.extra_user_pro : P.extra_user) + e2[1] * P.extra_till;
    lines.push({ module: x, mods: [x], price: P[x], extraUsers: e2[0], extraTills: e2[1], monthly: v2 });
    total += v2;
  });
  return { mods: m, bundle: best ? best.id : null, saves: save, lines: lines, total: total };
}
