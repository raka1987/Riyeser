// Riyeser prices for the desktop programs: US dollars a month, per business (not per person). F3: one price list.
// This is a copy of riyeser.com's list (website/prices.mjs). test/prices.test.js fails if the two ever differ, so
// change website/prices.mjs first, then this file. Central's licence window and the "trial ended" messages read
// their prices from here, never from text of their own. Pricing v4 (1 Dec 2026): two plans, Pro Tools and Business
// Suite; any program of a plan comes with the whole plan. Each program's entry is its plan's founding price.
const PRICE = Object.freeze({
  invoices: 15, basic: 15, pdf: 15, documents: 15, estimate: 15, as_built: 15,   // Pro Tools
  plus: 25, bookings: 25, calls: 25, payroll: 25, pos: 25,                       // Business Suite (calls = Riyeser Link Chat)
  users_included: 5,
  extra_user: 5,
  tills_included: 2,
  extra_till: 15,
  extra_company: 10,
});
// The two plans (the same as website/prices.mjs PLANS): founding price for the first 500 businesses, then the list price.
const PLANS = Object.freeze([
  { id: 'pro', name: 'Pro Tools', price: 29, founding: 15, mods: ['basic', 'estimate', 'as_built', 'pro_assets', 'pro_desk', 'pro_sign', 'pro_inspect', 'pro_vault', 'pro_reports', 'pro_fleet', 'pro_compliance', 'pro_automate', 'pro_draw'], programs: ['invoices', 'basic', 'pdf', 'documents', 'estimate'] },
  { id: 'business', name: 'Business Suite', price: 49, founding: 25, mods: ['plus', 'bookings', 'calls', 'payroll', 'pos'], programs: ['plus', 'bookings', 'calls', 'payroll', 'pos'] },
]);
const FOUNDING = Object.freeze({ places: 500, months: 12 });
// The paid programs, in the order they're listed (the same as website/prices.mjs PAID).
const PAID = [['invoices', 'Invoices'], ['basic', 'Accounting Basics'], ['plus', 'Accounting Plus'], ['bookings', 'Bookings'], ['calls', 'Riyeser Link Chat'], ['payroll', 'Payroll'], ['pos', 'POS'], ['as_built', 'As Built'], ['estimate', 'Riyeser Estimate'], ['pdf', 'PDF Plus'], ['documents', 'Documents']];
const BUNDLES = []; // no bundles: the two plans replaced them
const usd = (n) => `US$${n % 1 ? n.toFixed(2) : n}`;
const monthly = (id) => `${usd(PRICE[id])}/month`;
const nameOf = (id) => (PAID.find((x) => x[0] === id) || [id, id])[1];
const list = (ids) => { const n = ids.map(nameOf); return `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`; };

/** Everything the licence window says about prices, in one paragraph. */
function summary() {
  const [pro, biz] = PLANS;
  return 'All prices in US dollars, per business per month. Central is free forever. '
    + `Every paid program is free for 90 days, no card, then it comes with its plan: ${pro.name} ${usd(pro.founding)} (${list(pro.programs)}) `
    + `or ${biz.name} ${usd(biz.founding)} (${list(biz.programs)}). `
    + `That's the founding price for the first ${FOUNDING.places} businesses, for their first ${FOUNDING.months} months; then ${usd(pro.price)} a month (Pro Tools) and ${usd(biz.price)} a month (Business Suite). `
    + `Each plan includes ${PRICE.users_included} users; each extra user is ${usd(PRICE.extra_user)} a month for that plan (POS: ${PRICE.tills_included} registers and unlimited cashiers, each extra register ${usd(PRICE.extra_till)}). Your accountant signs in free. `
    + 'Pay yearly and get 2 months free. '
    + `Extra companies in Accounting: ${usd(PRICE.extra_company)} a month each.`;
}
/** What the renderer needs (it can't load this file itself). */
function forWindow() {
  return { summary: summary(), monthly: Object.fromEntries(PAID.map(([id]) => [id, monthly(id)])), extraUser: usd(PRICE.extra_user) };
}

module.exports = { PRICE, PLANS, FOUNDING, PAID, BUNDLES, usd, monthly, summary, forWindow };
