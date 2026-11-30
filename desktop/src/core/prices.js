// Riyeser prices for the desktop programs: US dollars a month, per business (not per person). F3: one price list.
// This is a copy of riyeser.com's list (website/prices.mjs). test/prices.test.js fails if the two ever differ, so
// change website/prices.mjs first, then this file. Central's licence window and the "trial ended" messages read
// their prices from here, never from text of their own. Pricing v2: Riyeser Link (module 'calls') is a paid program.
const PRICE = Object.freeze({
  // Pro Tools: US$10 a month each
  invoices: 10,   // Invoices (businesses that used it free before keep it free)
  basic: 10,      // Accounting Basics
  estimate: 10,   // Riyeser Estimate: free for 90 days from first use; not part of any bundle
  pdf: 10,        // Riyeser PDF (businesses that used it free before keep it free)
  as_built: 10,
  // Business Suite: US$20 a month each
  plus: 20,       // Accounting Plus (includes everything in Basics; never charged with Basics)
  bookings: 20,   // 5 staff calendars included
  calls: 20,      // Riyeser Link: chat, calls, desk phones, Riyeser Link Office, 20 GB of chat files
  payroll: 20,    // 5 office users included; unlimited employees
  pos: 20,        // 1 till included, unlimited cashiers
  // Riyeser Pro Tools (10 separate Windows programs, licence modules pro_*): each US$10 a month, extra users US$3
  pro_assets: 10, pro_desk: 10, pro_sign: 10, pro_inspect: 10, pro_vault: 10,
  pro_reports: 10, pro_fleet: 10, pro_compliance: 10, pro_automate: 10, pro_draw: 10,
  extra_user_pro: 3,
  users_included: 5,
  extra_user: 7,
  tills_included: 1,
  extra_till: 15,
  extra_company: 10,
});
// The paid programs, in the order they're listed (the same as website/prices.mjs PAID).
const PAID = [['invoices', 'Invoices'], ['basic', 'Accounting Basics'], ['plus', 'Accounting Plus'], ['bookings', 'Bookings'], ['calls', 'Riyeser Link'], ['payroll', 'Payroll'], ['pos', 'POS'], ['as_built', 'As Built'], ['estimate', 'Riyeser Estimate'], ['pdf', 'PDF']];
// Bundles: none since 1 Dec 2026 (the same as website/prices.mjs BUNDLES).
const BUNDLES = [];
const usd = (n) => `US$${n % 1 ? n.toFixed(2) : n}`;
const monthly = (id) => `${usd(PRICE[id])}/month`;

/** Everything the licence window says about prices, in one paragraph. */
function summary() {
  const list = PAID.map(([id, name]) => `${name} ${usd(PRICE[id])}${id === 'plus' ? ' (it includes Basics)' : ''}`);
  return 'All prices in US dollars, per business per month. Central and Desk Assistant are free forever. '
    + `Every paid program is free for 90 days, no card, then: ${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}. `
    + `Each includes ${PRICE.users_included} users; each extra user is ${usd(PRICE.extra_user)} a month for that program (POS: 1 till and unlimited cashiers, each extra till ${usd(PRICE.extra_till)}). Your accountant signs in free. `
    + 'Pay yearly and get 2 months free. '
    + 'Launch offer: 50% off your first 6 months after the free trial. '
    + `Extra companies in Accounting: ${usd(PRICE.extra_company)} a month each.`;
}
/** What the renderer needs (it can't load this file itself). */
function forWindow() {
  return { summary: summary(), monthly: Object.fromEntries(PAID.map(([id]) => [id, monthly(id)])), extraUser: usd(PRICE.extra_user) };
}

module.exports = { PRICE, PAID, BUNDLES, usd, monthly, summary, forWindow };
