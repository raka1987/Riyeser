// Riyeser prices (pricing v4, 1 Dec 2026): US dollars a month, per business (not per person). Change them here and every
// page follows. Two plans: Pro Tools and Business Suite. Any program of a plan comes with the whole plan. Each plan
// includes 5 users; each extra user is US$5 a month for that plan. POS has unlimited cashiers: 2 registers (tills)
// included, US$15 a month for each extra one; multi-branch is coming soon. Yearly = 10 months (2 months free).
// Founding price: the first 500 businesses that pay get Pro Tools for US$15 and Business Suite for US$25 for their first
// 12 months; after those 12 months, and for every business after the first 500, the price is US$29 and US$49.
// The database keeps the same list in riyeser_price() and riyeser_plan() (website/team/team-chat.sql) for billing and
// HQ's estimates, and team.js / hq.js / desktop prices.js have the same numbers: change them all.
export const PLANS = [
  // mods: what billing switches on; programs: what the website lists (Invoices, PDF and Documents come with Pro Tools)
  { id: 'pro', name: 'Pro Tools', price: 29, founding: 15, mods: ['basic', 'estimate', 'as_built', 'pro_assets', 'pro_desk', 'pro_sign', 'pro_inspect', 'pro_vault', 'pro_reports', 'pro_fleet', 'pro_compliance', 'pro_automate', 'pro_draw'], programs: ['invoices', 'basic', 'pdf', 'documents', 'estimate'] },
  { id: 'business', name: 'Business Suite', price: 49, founding: 25, mods: ['plus', 'bookings', 'calls', 'payroll', 'pos'], programs: ['plus', 'bookings', 'calls', 'payroll', 'pos'] },
];
export const FOUNDING = { places: 500, months: 12 };   // the first 500 businesses, for their first 12 months
/** Which plan a program (PRICE key) is in. */
// The 10 Pro Tools Windows programs (riyeser-pro-tools; licence modules pro_*): part of Pro Tools, no extra charge.
export const PRO_TOOLS = [['pro_assets', 'Assets'], ['pro_desk', 'Desk'], ['pro_sign', 'Sign'], ['pro_inspect', 'Inspect'], ['pro_vault', 'Vault'],
  ['pro_reports', 'Reports'], ['pro_fleet', 'Fleet'], ['pro_compliance', 'Compliance'], ['pro_automate', 'Automate'], ['pro_draw', 'Draw']];
export const PLAN_OF = { ...Object.fromEntries(PRO_TOOLS.map(([m]) => [m, 'pro'])), invoices: 'pro', basic: 'pro', pdf: 'pro', documents: 'pro', estimate: 'pro', as_built: 'pro',
  plus: 'business', bookings: 'business', calls: 'business', payroll: 'business', pos: 'business' };
export const planOf = (m) => PLANS.find((p) => p.id === PLAN_OF[m]) || null;
// Each program's entry is its plan's founding price (what a business pays today for the plan it's in).
export const PRICE = {
  invoices: 15, basic: 15, pdf: 15, documents: 15, estimate: 15, as_built: 15,   // Pro Tools
  plus: 25, bookings: 25, calls: 25, payroll: 25, pos: 25,                       // Business Suite (calls = Riyeser Link)
  users_included: 5,
  extra_user: 5,
  tills_included: 2,
  extra_till: 15,
  extra_company: 10,
};
// What each collection costs (founding price) and its list price, for the collection pages and the pricing page.
export const COLLECTION_PRICE = { free: 0, pro: 15, business: 25 };
export const COLLECTION_LIST = { pro: 29, business: 49 };
// The paid programs, in the order they're listed: [module id, name].
export const PAID = [['invoices', 'Invoices'], ['basic', 'Accounting Basics'], ['plus', 'Accounting Plus'], ['bookings', 'Bookings'], ['calls', 'Riyeser Link'], ['payroll', 'Payroll'], ['pos', 'POS'], ['as_built', 'As Built'], ['estimate', 'Riyeser Estimate'], ['pdf', 'PDF'], ['documents', 'Documents']];
export const LOWEST = Math.min(...PLANS.map((p) => p.founding));
// No bundles: the two plans replaced them (1 Dec 2026).
export const BUNDLES = [];
// Riyeser Link file storage per business, in GB (space for files shared in chat; not hosting).
export const STORAGE_GB = { link: 20 };
/** 25 -> "US$25", 12.5 -> "US$12.50" */
export const usd = (n) => `US$${n % 1 ? n.toFixed(2) : n}`;

/** A plan's monthly price, the same sums as riyeser_plan() in the database.
 *  P = PRICE, PL = PLANS, mods = module ids (any program of a plan brings the plan), users = {pro|business: users}
 *  (missing: 5), tills = POS registers, founding = the founding price (else the list price).
 *  Returns { plans, mods, lines: [{ plan, name, price, users, extraUsers, extraTills, monthly }], total }.
 *  Written without anything from outside it, so the website's calculator can carry a copy of it. */
export function planPrice(P, PL, mods, users, tills, founding) {
  var lines = [], total = 0, ids = [], all = [];
  var t = Math.max(1, Math.round(Number(tills) || 1));
  PL.forEach(function (pl) {
    var on = mods.some(function (m) { return pl.mods.indexOf(m) >= 0 || pl.programs.indexOf(m) >= 0 || m === pl.id; });
    if (!on) return;
    ids.push(pl.id); all = all.concat(pl.mods);
    var n = users && users[pl.id] != null ? Math.round(Number(users[pl.id])) : P.users_included;
    n = Math.max(1, isFinite(n) ? n : P.users_included);
    var eu = Math.max(0, n - P.users_included), et = pl.id === 'business' ? Math.max(0, t - P.tills_included) : 0;
    var price = founding === false ? pl.price : pl.founding;
    var v = price + eu * P.extra_user + et * P.extra_till;
    lines.push({ plan: pl.id, name: pl.name, price: price, list: pl.price, users: n, extraUsers: eu, extraTills: et, monthly: v });
    total += v;
  });
  return { plans: ids, mods: all, lines: lines, total: total };
}
