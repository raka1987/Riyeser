// Riyeser prices (pricing v4, 1 Dec 2026): US dollars a month, per business (not per person). Change them here and every
// page follows. Two plans: Pro Tools and Business Suite. Any program of a plan comes with the whole plan. Each plan
// includes 5 users; each extra user is US$5 a month for that plan. POS has unlimited cashiers: 2 registers (tills)
// included, US$15 a month for each extra one; multi-branch is coming soon. Yearly = 10 months (2 months free).
// Founding price: the first 500 businesses that pay get Pro Tools for US$15 and Business Suite for US$25 for their first
// 12 months; after those 12 months, and for every business after the first 500, the price is US$29 and US$49.
// The numbers come from price-manifest.json: the newest prices published in HQ (Products & Pricing), fetched by
// fetch-prices.mjs from the database's published_prices() (FIX-02). Change prices in HQ, not here; the build fails if the
// file is missing or wrong. Billing (billing_quote) is what's charged; these are what the website shows.
import { readFileSync } from 'node:fs';
/** What's wrong with a public price list (published_prices() / price-manifest.json); [] when it's usable. */
export function checkManifest(m) {
  const p = [];
  const num = (v, what, min = 0) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < min) p.push(`${what} must be a number of at least ${min}`); };
  if (!m || typeof m !== 'object') return ['not a price list'];
  if (m.schema !== 1) p.push(`schema ${m.schema} (this website reads schema 1)`);
  if (!Number.isInteger(m.version) || m.version < 1) p.push('no price version');
  if (m.currency !== 'USD') p.push(`currency ${m.currency} (the website shows US dollars)`);
  for (const id of ['pro', 'business']) {
    const pl = m.plans && m.plans[id];
    if (!pl) { p.push(`no ${id} plan`); continue; }
    num(pl.list, `${id} list price`, 1); num(pl.founding, `${id} founding price`);
    if (pl.founding > pl.list) p.push(`${id} founding price is above its list price`);
  }
  num(m.users_included, 'users_included', 1); num(m.extra_user, 'extra_user'); num(m.tills_included, 'tills_included', 1);
  num(m.extra_till, 'extra_till'); num(m.extra_company, 'extra_company'); num(m.trial_days, 'trial_days');
  num(m.yearly_months_charged, 'yearly_months_charged', 1);
  num(m.founding && m.founding.places, 'founding places'); num(m.founding && m.founding.months, 'founding months', 1);
  return p;
}
export const MANIFEST = JSON.parse(readFileSync(new URL('./price-manifest.json', import.meta.url), 'utf8'));
{ const bad = checkManifest(MANIFEST); if (bad.length) throw new Error(`website/price-manifest.json: ${bad.join('; ')}. Run node website/fetch-prices.mjs.`); }
export const PRICE_VERSION = MANIFEST.version;
const M = MANIFEST;
export const PLANS = [
  // mods: what billing switches on; programs: what the website lists (Invoices, PDF and Documents come with Pro Tools)
  { id: 'pro', name: 'Pro Tools', price: M.plans.pro.list, founding: M.plans.pro.founding, mods: ['basic', 'estimate', 'as_built', 'pro_assets', 'pro_desk', 'pro_sign', 'pro_inspect', 'pro_vault', 'pro_reports', 'pro_fleet', 'pro_compliance', 'pro_automate', 'pro_draw'], programs: ['invoices', 'basic', 'pdf', 'documents', 'estimate'] },
  { id: 'business', name: 'Business Suite', price: M.plans.business.list, founding: M.plans.business.founding, mods: ['plus', 'bookings', 'calls', 'payroll', 'pos'], programs: ['plus', 'bookings', 'calls', 'payroll', 'pos'] },
];
export const FOUNDING = { places: M.founding.places, months: M.founding.months };   // the first 500 businesses, for their first 12 months
/** Which plan a program (PRICE key) is in. */
// The 10 Pro Tools Windows programs (riyeser-pro-tools; licence modules pro_*): part of Pro Tools, no extra charge.
export const PRO_TOOLS = [['pro_assets', 'Assets'], ['pro_desk', 'Desk'], ['pro_sign', 'Sign'], ['pro_inspect', 'Inspect'], ['pro_vault', 'Vault'],
  ['pro_reports', 'Reports'], ['pro_fleet', 'Fleet'], ['pro_compliance', 'Compliance'], ['pro_automate', 'Automate'], ['pro_draw', 'Draw']];
export const PLAN_OF = { ...Object.fromEntries(PRO_TOOLS.map(([m]) => [m, 'pro'])), invoices: 'pro', basic: 'pro', pdf: 'pro', documents: 'pro', estimate: 'pro', as_built: 'pro',
  plus: 'business', bookings: 'business', calls: 'business', payroll: 'business', pos: 'business' };
export const planOf = (m) => PLANS.find((p) => p.id === PLAN_OF[m]) || null;
// Each program's entry is its plan's founding price (what a business pays today for the plan it's in).
export const PRICE = {
  ...Object.fromEntries(['invoices', 'basic', 'pdf', 'documents', 'estimate', 'as_built'].map((k) => [k, M.plans.pro.founding])),   // Pro Tools
  ...Object.fromEntries(['plus', 'bookings', 'calls', 'payroll', 'pos'].map((k) => [k, M.plans.business.founding])),   // Business Suite (calls = Riyeser Link Chat)
  users_included: M.users_included,
  extra_user: M.extra_user,
  tills_included: M.tills_included,
  extra_till: M.extra_till,
  extra_company: M.extra_company,
};
// What each collection costs (founding price) and its list price, for the collection pages and the pricing page.
export const COLLECTION_PRICE = { free: 0, pro: M.plans.pro.founding, business: M.plans.business.founding };
export const COLLECTION_LIST = { pro: M.plans.pro.list, business: M.plans.business.list };
// The paid programs, in the order they're listed: [module id, name].
export const PAID = [['invoices', 'Invoices'], ['basic', 'Accounting Basics'], ['plus', 'Accounting Plus'], ['bookings', 'Bookings'], ['calls', 'Riyeser Link Chat'], ['payroll', 'Payroll'], ['pos', 'POS'], ['as_built', 'As Built'], ['estimate', 'Riyeser Estimate'], ['pdf', 'PDF Plus'], ['documents', 'Documents']];
export const LOWEST = Math.min(...PLANS.map((p) => p.founding));
// No bundles: the two plans replaced them (1 Dec 2026).
export const BUNDLES = [];
// Riyeser Link Chat file storage per business, in GB (space for files shared in chat; not hosting).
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
