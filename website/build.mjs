// Builds the Riyeser website into website/public (plain HTML, no server needed - GitHub Pages or any host).
//   node website/build.mjs
// Edit the text here; every page shares the same header, footer and download buttons.
import { mkdirSync, writeFileSync, cpSync, rmSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { helpGuides } from './help.mjs';
import { troubleshoot } from './content/troubleshoot.mjs';
import { developerPages, DEV_PAGES } from './developers.mjs';
import { connectSection, connectTeaser } from './connect.mjs';
import { minifyDir, minifyHtml } from './minify.mjs';
import { PRICE, STORAGE_GB, PLANS, FOUNDING, COLLECTION_PRICE, COLLECTION_LIST, planOf, planPrice, usd } from './prices.mjs';
import { PRO_INFO } from './content/protools.mjs';
import { GUIDES } from './content/guides.mjs';
import { header, footer, homeBody, productsBody, collectionBody, devBody, pricingTop, RD_JS, productCard } from './redesign.mjs';
import { COLLECTIONS, PRODUCTS, PRO_TOOLS_RELEASE } from './catalogue.mjs';
import { STATUS, WHERE, NET, CHECKED, FACTS, FEATURES, COMPARE_ACCOUNTING, COMPARE_LINK, FAQ as PROG_FAQ, HARDWARE, COUNTRIES } from './content/features.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT = process.env.OUT_DIR || join(ROOT, 'public');
const SITE = process.env.SITE_URL || 'https://riyeser.com';
// Installers are attached to the latest GitHub Release under these fixed names, so links never go stale.
// Releases are published in the public downloads repository (docs/GOING-PRIVATE.md on main): the one place to change
// its name. OLD_REPO is the code repository, where releases were published before: the pages below fall back to it
// while the downloads repository has no release yet, so the site works before and after the switch.
const DOWNLOADS_REPO = 'raka1987/riyeser-downloads';
const OLD_REPO = 'raka1987/Riyeser';
const RELEASES = `https://github.com/${DOWNLOADS_REPO}/releases/latest/download`;
const GH_API = (repo) => `https://api.github.com/repos/${repo}/releases`;
// A release file's address in the public downloads repository (for the download counter's answer). Only the downloads
// repository is allowed here, so the code repository's name is never written into a shipped page.
const GH_FILE_RE = `/^https:\\/\\/github\\.com\\/${DOWNLOADS_REPO.replace(/[/.-]/g, '\\$&')}\\/releases\\//i`;
const EMAIL = 'info@riyeser.com';
// Turn on once a release with RiyeserServices-Setup.exe is published.
const SERVICES_WIN = process.env.SERVICES_WIN !== '0';
// Riyeser Payroll's installer is in the release from the first release after module/payroll was added.
const PAYROLL_WIN = process.env.PAYROLL_WIN !== '0'; // in the release since riyeser-2026.11.22-9
// Where the site lives: '/' on riyeser.com, '/Riyeser/' on the temporary github.io address (set by the publish workflow).
const BASE = process.env.SITE_BASE || '/';
const TERMS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'content', 'terms.html'), 'utf8');
// As Built (the web app). It runs at riyeser.com today; when it moves to app.riyeser.com, change this one line.
const SERVICES_APP = process.env.SERVICES_APP || 'https://riyeser.com';
// As Built is off the website for now (its Windows app is unaffected). Set ASBUILT_WEB=1 to bring it back.
const ASBUILT = process.env.ASBUILT_WEB === '1';
const SERVICES_MOVED = !/^https:\/\/riyeser\.com\/?$/.test(SERVICES_APP);

const ALL_PROGRAMS = [
  { id: 'central', name: 'Riyeser Central', short: 'Central', icon: 'R', file: 'RiyeserCentral-Setup.exe',
    one: 'The home screen for your business: every Riyeser program one click away, each showing what needs you today (money owed, bookings, the next pay run), and Central installs and updates them for you.',
    pitch: 'Start your day knowing exactly what needs doing.',
    shot: 'central-home.webp' },
  { id: 'invoices', name: 'Riyeser Invoices', short: 'Invoices', icon: '🧾', file: 'RiyeserInvoices-Setup.exe',
    one: 'Invoicing for sole traders and small businesses: quotes, invoices, customers and getting paid. Part of Pro Tools: ' + usd(COLLECTION_PRICE.pro) + ' a month (founding price, then ' + usd(COLLECTION_LIST.pro) + ') after the 90-day free trial.',
    pitch: 'Send invoices and get paid.' },
  { id: 'accounting-basics', name: 'Riyeser Accounting Basics', short: 'Accounting Basics', icon: '📗', file: 'RiyeserAccountingBasics-Setup.exe',
    one: `Invoicing, quotes, customers, stock reordering and expense claims for shops and sole traders. Free for 90 days, no card.`,
    pitch: 'Invoice, get paid and keep stock.' },
  { id: 'accounting', name: 'Riyeser Accounting Plus', short: 'Accounting Plus', icon: '📒', file: 'RiyeserAccountingPlus-Setup.exe',
    one: `Complete double-entry accounting: everything in Basics plus bank reconciliation, journals, jobs, budgets and the full set of reports. Free for 90 days, no card. You pay for Plus instead of Basics, never both.`,
    pitch: 'Know who owes you, and who you owe.',
    shot: 'accounting.webp',
    note: 'Pick your country when you set up: it fills in your tax, currency and financial year for you to check and confirm. Its built-in payroll is an Australian estimate only (not the ATO tax tables, and no Single Touch Payroll), so don\'t use it for real pay runs yet: use Riyeser Payroll, or your current payroll. Have your accountant check your setup before relying on it for tax.' },
  { id: 'pos', name: 'Riyeser POS', short: 'POS', icon: '🧾', file: 'RiyeserPOS-Setup.exe',
    one: `Point-of-sale software for retail shops, cafés and restaurants: a touch-friendly till, with cash and card on your own EFTPOS machine. Every sale goes straight into your books. Free for 90 days, no card.`,
    pitch: 'Sell at the counter. Your accounting records update automatically.',
    shot: 'pos-till.webp',
    note: 'Riyeser POS is its own app. It opens the same company file as Accounting Basics or Plus, but you don\'t need Accounting to use it.' },
  { id: 'bookings', name: 'Riyeser Bookings', short: 'Bookings', icon: '📅', file: 'RiyeserBookings-Setup.exe',
    one: `Book and schedule trades jobs, appointments or restaurant tables, sign jobs off on site, then invoice them in one click. Free for 90 days, no card.`,
    pitch: 'Every job and appointment, on one calendar.' },
  // Riyeser Estimate (licence module 'estimate'): part of Pro Tools, sharing the plan's 90-day free trial like every other
  // program (one trial per plan, owner 3 Dec 2026; businesses from before keep its first-use trial: team-chat.sql).
  { id: 'estimate', name: 'Riyeser Estimate', short: 'Estimate', icon: '📐', file: 'RiyeserEstimate-Setup.exe',
    one: `Measure jobs on a plan, a photo or the map, and turn them into quotes. Free for 90 days, then ${usd(PRICE.estimate)} a month.`,
    pitch: 'Measure the job, send the quote.',
    note: 'Sizes measured on satellite imagery are estimates: check them on site. The imagery can be years old and roof pitch can\'t be seen from above.' },
  { id: 'payroll', name: 'Riyeser Payroll', short: 'Payroll', icon: '🕒', file: PAYROLL_WIN ? 'RiyeserPayroll-Setup.exe' : null,
    one: `Rosters, time clock, timesheets, overtime and public holiday rates, pay runs, payslips and leave — and export every payslip as a PDF in one click. Free for 90 days, no card.`,
    pitch: 'Pay day without the paperwork.',
    note: 'For Australia (PAYG from the ATO\'s Schedule 1 and 8, and super) and New Zealand (PAYE and KiwiSaver from Inland Revenue\'s 2026–27 rules), both in beta, Fiji (PAYE and FNPF from the rates you enter) or another country (you enter the tax brackets). Single Touch Payroll and payday filing are not made here, so keep reporting the way you do now. Rates are filled in as a starting point: check them before you pay staff.' },
  // Riyeser Documents (formerly Riyeser Desk Assistant; its old pages programs/desk-assistant.html and
  // help/desk-assistant.html forward here, see "old riyeser.com addresses"). Releases carry its installer
  // as RiyeserDocuments-Setup.exe and, for old links and older Centrals, RiyeserDeskAssistant-Setup.exe: the old name
  // is used here because every release has it (the new name only from the first Riyeser Documents release).
  { id: 'documents', name: 'Riyeser Documents', short: 'Documents', icon: '🗂', file: 'RiyeserDeskAssistant-Setup.exe',
    one: 'Scan, file and find every office document. Scans from the office printer and uploads land in one Inbox, each with a suggested folder: file them in one click. Search the text inside every scan, with folder access for each person.',
    pitch: 'Every paper in its place.',
    shot: 'documents-inbox.webp' },
  // Riyeser Link Chat (formerly Riyeser Team). Its Windows installer keeps the old file name, so installed copies update in place.
  // A paid program (module 'calls'). Chat only for now (owner, 3 Dec 2026): calls and Riyeser Link Office are switched
  // off while Link Office is redesigned. They come back here when the redesign ships.
  { id: 'link', name: 'Riyeser Link Chat', short: 'Riyeser Link Chat', icon: '💬', file: 'RiyeserTeam-Setup.exe', shot: 'team-chat.webp',
    one: `Team chat for your business: channels for jobs and the office, direct messages, and ${STORAGE_GB.link} GB for files shared in chat. Free for 90 days, no card.`,
    pitch: 'Your whole team, in one conversation.' },
  { id: 'pdf', name: 'Riyeser PDF Plus', short: 'PDF Plus', icon: '📕', file: 'RiyeserPDF-Setup.exe',
    one: 'Open, fill in, sign, combine and edit PDFs — even scanned ones.',
    pitch: 'Drawings and forms, done on the PC.',
    shot: 'pdf.webp' },
  { id: 'services', name: 'As Built', short: 'As Built', icon: '🏗', file: SERVICES_WIN ? 'RiyeserServices-Setup.exe' : null, link: `${SERVICES_APP}/?demo`, linkLabel: 'Try the demo',
    one: 'Map every cable, pipe and duct on your drawings as it goes in — with inspections, test results and photos — and the as-builts are done at handover.',
    pitch: 'Map every service while the building goes up.', custom: true },
];
// Short words for program cards (one line each) and the Programs menu.
const CARD = {
  central: ['Your home screen for every program.', 'Home screen and updates'],
  invoices: ['Quotes customers accept, invoices and getting paid.', 'Quotes and invoicing'],
  'accounting-basics': ['Invoices, quotes, stock reordering and expense claims.', 'Invoicing and stock'],
  accounting: ['Complete books, bank reconciliation and BAS.', 'Complete accounting and bank reconciliation'],
  pos: ['Point-of-sale software for retail and hospitality.', 'Point of sale for retail and hospitality'],
  bookings: ['Jobs, appointments, tables and on-site sign-off.', 'Jobs, appointments, on-site sign-off'],
  estimate: ['Measure on a plan, a photo or the map, then quote.', 'Measure and quote'],
  payroll: ['Rosters, timesheets, pay runs and payslips.', 'Rosters and pay runs'],
  documents: ['Scan, file and find every office document.', 'Scan, file and find documents'],
  link: ['Team chat for your business.', 'Team chat'],
  pdf: ['Open, fill in, sign and combine PDFs.', 'Fill, sign and edit PDFs'],
  services: ['Cables, pipes and ducts on your plans.', 'Services on your drawings'],
};
for (const p of ALL_PROGRAMS) [p.card, p.tag] = CARD[p.id];
// Free programs first, then the paid ones, each group A to Z. Every list on the site (menus, finder, grids, downloads,
// footer, pricing) uses this order. Riyeser Link Office sits right after Riyeser Link Chat (it comes with it).
const FREE_TOOLS = ['central'];
const ORDER = ['central', 'documents', 'invoices', 'pdf', 'accounting-basics', 'accounting', 'bookings', 'estimate', 'link', 'payroll', 'pos', 'services'];
ALL_PROGRAMS.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
for (const p of ALL_PROGRAMS) p.free = FREE_TOOLS.includes(p.id);
const FREE_HEAD = 'Free programs';
// What each free program includes, and its real limits. null = no limits. Shown on the pricing page and on each free
// program's page.
const FREE_INFO = {
  central: { inc: 'Your home screen: installs and updates every Riyeser program, what needs you in each one, search and the first-day checklist.', lim: null },
  invoices: { inc: 'Unlimited quotes, invoices, customers and payments received, who owes you, and PDF copies to print or attach to your email.', lim: null,
    up: `For stock, bills, money in and out and reports, move up to Accounting Basics (${usd(PRICE.basic)}/month): it opens the same company file.` },
  pdf: { inc: 'Open, fill in, sign, edit, combine and split PDFs, and read scanned pages.', lim: null },
  documents: { inc: 'The office document library: department folders, the Inbox with suggested folders, search inside scans, scanning from the office printer, People & access, the Recycle bin and history.', lim: null },
};
// ---------- prices next to each program (every number from prices.mjs) ----------
// Each paid program's entry in PRICE (Riyeser Link Chat is the 'calls' module).
const MOD = { invoices: 'invoices', pdf: 'pdf', documents: 'documents', 'accounting-basics': 'basic', accounting: 'plus', bookings: 'bookings', link: 'calls', payroll: 'payroll', pos: 'pos', services: 'as_built', estimate: 'estimate' };
/** The plan a program is in: "Pro Tools" or "Business Suite". */
const planName = (m) => (planOf(m) || {}).name || '';
/** "founding price for the first 500 businesses, then US$29" */
const foundingNote = (m) => `founding price for the first ${FOUNDING.places} businesses, then ${usd((planOf(m) || {}).price || 0)}`;
/** What's included in each paid program's price, in plain words (all numbers from PRICE and PLANS). */
const INCL = {
  pos: [`With every Business Suite program · ${PRICE.users_included} users · ${PRICE.tills_included} registers · unlimited cashiers`, `+${usd(PRICE.extra_user)} a month per extra user, +${usd(PRICE.extra_till)} per extra register · multi-branch coming soon`],
  payroll: [`With every Business Suite program · ${PRICE.users_included} users · unlimited employees`, `+${usd(PRICE.extra_user)} a month per extra user`],
};
const inclOf = (m) => INCL[m] || [`With every ${planName(m)} program · ${PRICE.users_included} users included`, `+${usd(PRICE.extra_user)} a month per extra user`];
const inclLine = (m) => inclOf(m).join(' · ');
/** Where space is tight (menu rows): "US$15/month · Pro Tools" */
const priceShort = (m) => `${usd(PRICE[m])}/month for all of ${planName(m)}`;
const USERS_NOTE = `Two plans, one price each per business: Pro Tools ${usd(COLLECTION_PRICE.pro)} and Business Suite ${usd(COLLECTION_PRICE.business)} a month (founding price), ${PRICE.users_included} users included in each; extra users ${usd(PRICE.extra_user)} a month. POS: ${PRICE.tills_included} registers and unlimited cashiers. Your accountant signs in free.`;
/** Where the two buttons go: create an account (or sign in), then Riyeser home opens "Add to my plan" for these programs. */
// buy: true (&buy=1: choose when to start paying) or 'now' (&buy=now: "Buy now: start my paid plan today" ticked)
const BUY_LINK = (mods, buy, extra = '') => `/link/?signup&add=${mods}${extra}${buy === 'now' ? '&buy=now' : buy ? '&buy=1' : ''}`;
/** "Start free for 90 days" and "Buy now" for a paid program (m = its PRICE key). */
// Invoices can't be bought online yet (billing and the Invoices program get it in a later update): no buy buttons.
const buyBtns = (m, cls = '') => m === 'invoices' || m === 'pdf' || m === 'documents' ? `<p class="muted small">${m === 'pdf' ? 'PDF Plus' : m === 'documents' ? 'Documents' : 'Invoices'} stays free until its paid version is released. Then it comes with Pro Tools (${usd(PRICE[m])} a month after a 90-day free trial), and businesses already using it keep it free.</p>` : `<div class="buybtns${cls ? ' ' + cls : ''}" data-buy="${m}"><a class="btn s sm" href="${BUY_LINK(m, false)}">Start your free trial</a><a class="btn p sm" href="${BUY_LINK(m, 'now')}">Buy now</a></div>`;

// ---------- what each program includes ----------
// Checked against the programs themselves (November 2026): Accounting Basics / Plus, Invoices, POS and Bookings on main
// (riyeser/), Payroll on module/payroll, Central, PDF, Riyeser Documents and Link Office in desktop/, Riyeser Link Chat in
// website/team/. Only what the program does today; "coming soon" only where the site already says so.
const INCLUDES = {
  estimate: ['Six easy steps: customer, how to measure, measure, trade template, price, send', 'Type in sizes: rooms (walls less doors and windows), areas, lengths, counts, volumes and hours, from a tape or a laser measurer',
    'Plans and photos: open a PDF or a picture, set the scale from one known size, then draw areas (with cut-outs), lengths and counts',
    'The map: draw roofs with their pitch (ridges, hips, valleys, eaves and barges), fences with posts and gates, driveways and lawns',
    'Metric or imperial (m², sq ft, roofing squares, cu yd), in your own currency, tax name and date format',
    'Trade templates for roofing, fencing, decking, painting, flooring, tiling, plastering, concreting, paving, landscaping, cleaning, gutters, insulation, electrical and plumbing: waste, pack sizes and your rates',
    'Your profit and margin on every estimate (only you see it), a supplier price list import, and Duplicate to reuse a past job',
    'One click makes the quote, with a measurements page and your drawing; it opens in Riyeser Invoices, Bookings and Accounting to become an invoice or a job'],
  central: ['Every Riyeser program you have, one click away', 'Installs and updates Riyeser programs (Add a program)',
    'Money owed to you, overdue invoices and bills to pay, from Riyeser Accounting', 'Your last pay run, from Riyeser Payroll',
    'Recent activity, invoices to chase and shortcuts (open the till, new invoice, new booking, run payroll)',
    'One search box for your documents: by name or the words inside, from Riyeser Documents', 'Recent documents: pick up the files you opened last', 'A getting-started checklist',
    'Demo mode: try every program with a sample business', 'Your company and Riyeser licence in one place', 'Light and dark look'],
  invoices: ['Today, your home screen: unpaid invoices (overdue first), money in this week and the calls you said you\'d make', 'Quotes and tax invoices with your business details',
    'Quotes with a valid-until date: mark them accepted or declined, and late ones show as expired', 'Turn an accepted quote into an invoice in one click, or into a Riyeser Bookings job',
    'A page for each customer: every quote, invoice, payment and booking in one list, with notes and call-back reminders', 'Customers and customer statements',
    'Receive payments, including part payments and one payment across several invoices', 'Who owes me: what each customer owes and what is overdue',
    'Print, download or save any invoice or quote as a PDF', 'Users with their own sign-in', 'Unlimited invoices, customers and payments',
    'Works on your PC with no internet', 'Accounting Basics or Plus opens the same company file when you need more'],
  'accounting-basics': ['Everything in Riyeser Invoices', 'Today, your home screen: today\'s sales, money in this week, unpaid invoices, bills due, low stock, follow-ups and claims to approve',
    'Quotes, orders and invoices, with GST', 'Quotes customers accept: valid-until date, accepted, declined or expired, then the invoice in one click',
    'Customers, credit limits and statements', 'A page for each customer and supplier: everything with them in one list, with notes and "call back on" reminders',
    'Suppliers, bills and paying bills', 'Stock items with average cost and stocktake',
    'Low stock and reorder: set a reorder-up-to level and a preferred supplier, then Order these makes one purchase order per supplier',
    'Receive deliveries in full or in parts: the stock comes in and the bill is made for you',
    'Expense claims: staff claim with a photo or PDF of the receipt, a manager approves or declines, and it goes in the books as a bill owed to them or paid from the bank',
    'Money in and money out, with GST worked out',
    'Pay runs brought in from Riyeser Payroll, with rostered and paid hours side by side', 'Works with Riyeser POS: till sales land as paid invoices',
    'Reports: Profit & Loss, GST summary, who owes you, what you owe, sales by customer and item, purchases by supplier, stock value and items to reorder',
    'Print any report or export it to CSV for Excel', 'Business overview: income, expenses, cash, overdue invoices, bills to pay and low stock',
    'Users and roles, and an audit trail', 'More than one company with one sign-in (extra companies charged separately)'],
  accounting: ['Everything in Accounting Basics', 'The Today screen, customer pages, expense claims and stock reordering, as in Basics', 'Bank reconciliation, with undo', 'Bank statement import (CSV): allocate or split each line in one click',
    'Transfer money between accounts', 'Payroll in your books: employees, pay runs and payslips (an Australian estimate for now: not for real pay runs until the ATO tax tables and Single Touch Payroll are in)',
    'General journal, reversing entries and search transactions', 'Jobs (job costing) and monthly budgets', 'Tax codes and a tax report: the BAS / GST summary (G1, 1A, 1B, W1, W2 and more) in Australia, a VAT or GST summary elsewhere',
    'Lock a period once it is lodged', 'Every report: Balance Sheet, Trial Balance, General Ledger, Budget vs Actual, cash movement, Job P&L and payroll summary'],
  pos: ['Retail or restaurant setup', 'Product tiles with photos, categories, Favourites, search and barcode scanning', 'Hold a sale and come back to it',
    'Tables, kitchen dockets and takeaway (restaurant setup)', 'Cash with the change worked out, or card',
    'Card payments on your own EFTPOS machine: key in the amount, then tap Approved or Declined, and add the last 4 digits and auth code from the slip if you like', 'Declined? Try again or take another way to pay',
    'Tips, cash out and surcharges on card, and split a sale between card and cash', 'Card refunds: done on your card machine and recorded on the till',
    'Protected against charging a card twice; if the till closes mid-payment, it picks up where it left off', 'Close of day: card totals by card type, to match the card machine\'s settlement',
    'Each till set up its own way: Not linked, Manual (your own unlinked machine) or a Practice terminal for training and demos', 'Linked card machines (Windcave, Stripe Terminal) are planned: not available yet',
    'Tax-invoice receipts to print',
    'Named tills (Till 1, Bar, Front counter), each opened with a float; every sale records its till', 'Refunds, voids and big discounts need a manager PIN or card, and stay in the audit trail', 'Close the till: count the drawer and print the Z-report',
    "Today's sales: takings, sales by hour, best sellers and how people paid", 'Today in the menu: today\'s sales, money in this week, low stock and the calls you said you\'d make',
    'Products, stock and stocktake', 'Managers see a low-stock note on the till when a product reaches its reorder level (it never stops a sale)',
    'A page for each customer: everything they\'ve bought, with notes and call-back reminders',
    'Every sale lands in your books as a paid invoice, with stock and GST updated'],
  bookings: ['Trades & site jobs, appointments, or restaurant tables', 'Day and week calendar, with a column for each staff member or table',
    'Warns you before double-booking a person or a table, and checks a table has enough seats', 'Booked, confirmed, in progress, done, cancelled and no-show, colour-coded',
    'Trades jobs with several visits, time and parts, at a fixed price or time and materials',
    'On site: big Start and Finish buttons record the time on site', 'A checklist for each job type, ticked off on site', 'Before and after photos from the phone or tablet camera',
    'The customer signs on screen, and the job sheet locks (a manager can unlock it)', 'A job sheet PDF to view, download or email to the customer',
    'Invoice this job: labour at the job type\'s or staff member\'s rate, plus parts', 'Jobs made from an accepted quote, already priced', 'Invoice a job in one click, in Riyeser Accounting or Invoices',
    'One list of finished jobs still waiting for an invoice', 'Today, your home screen: today\'s bookings and the calls you said you\'d make',
    'A page for each customer: bookings, quotes, invoices and payments in one list, with notes and call-back reminders',
    'Opens the same company file as Accounting, Invoices and POS, so customers are shared', 'Customers book online: a booking form on your website or your own riyeser.com booking page (beta: needs the internet, a Riyeser account and Riyeser Central on one PC)'],
  payroll: ['Weekly roster: shifts for each person and day, open shifts, copy last week, and drag a shift to move it',
    'Roster warnings for overlapping shifts, leave already booked, shifts over 12 hours and long weeks', 'Hours and estimated wages for each person and the week',
    'Publish the roster: staff see their shifts on the time clock and the Roster page, printed, or as a WhatsApp / SMS text',
    'Time clock on a shared PC: staff tap their name and a 4-digit PIN', 'Timesheets by person or as a list, with several shifts a day and supervisor approval',
    'Bulk Entry: enter or fix start and finish times for everyone on a day at once, including double shifts and overnight shifts',
    'Finalise payroll from the timesheets: what still needs a look (not approved, still clocked in, public holidays), then straight to the pay run',
    'Overtime, weekend, night and public holiday rates: generic starting rules you set to your award, agreement or wage order, only paid once you have checked them',
    'A public holiday list for each year (paste it from your government\'s list): worked holidays at the holiday rate, and a normal day\'s pay for a holiday off',
    'Timesheets show early and late starts and finishes against the published roster', 'Fill a pay run\'s hours from the roster for staff who don\'t clock in',
    'Rostered and paid hours side by side on each pay run, and in the pay run sent to Riyeser Accounting',
    'Pay runs weekly, fortnightly, twice a month or monthly: preview, then finalise', 'Tax and super worked out for Australia, New Zealand or Fiji, unpaid break rules and regular deductions',
    'Payslips with year-to-date totals: print, save as PDFs or email', 'Staff can see their own payslips and timesheets',
    'Annual and sick leave: entitlement, taken and left', 'Bring in monthly Excel wage reports', 'Bank statement check: wage payments matched to staff (PDF, CSV or Excel)',
    'Access by area: Owner, Payroll officer, Supervisor, Employee and Read-only', 'Audit trail and login history', 'A backup every day (the last 30 kept)'],
  documents: ['One shared library for the office, on this PC or a shared network folder', 'Department folders (Accounts, Admin, Jobs, Payroll & HR, Sales…), real Windows folders',
    'An Inbox for new documents, each with a suggested folder: from your filing rules, where you filed similar ones, and what the document is',
    'File it in one click, change the folder (it learns), or File all as suggested', 'Reads scans and photos (OCR), so search finds the words inside them',
    'Upload, or drag files onto the window: your original stays where it was', 'Scan from a scanner on this PC (Windows\' own scan window)',
    'Scan to folder from the office printer, with steps for HP, Canon, Brother, Ricoh, Kyocera and Epson', 'Show scans, photos or documents, filter by who it came from, and sort',
    'Preview PDFs and pictures; open, print, move, rename or delete one document or several', 'Recycle bin: deleted documents kept for 30 days, then restore with one click',
    'History: who added, filed, moved, renamed, printed, deleted and restored what', 'People & access for each folder: No access, View, Add, Edit or Full, for everyone, groups or one person',
    'Private documents, and the owner always has Full access', 'Light and dark look',
    'Coming: Riyeser cloud sync, connecting offices on different sites, and share links'],
  link: ['Channels for each topic, job or site', 'Private chats: only the people you choose can see them', 'Direct messages between two people',
    'Reactions, pinned chats and files shared in chat', 'INV-1047 or Booking 12 stands out in a message', 'Unread counts on every chat',
    'Branches with their own join code',
    'Invite your team with one link', 'On your PC (the Riyeser Link Chat app starts with Windows), in any web browser and on phones', 'Each business only ever sees its own team',
    `${STORAGE_GB.link} GB of space per business for files shared in chat, up to 25 MB a file (not hosting)`],
  'link-office': ['Install it on one Windows PC at the office that stays on, and sign in with your Riyeser account',
    'It brings in your people, extensions and branches from Riyeser Link Chat', 'Plug in Yealink, Grandstream, Snom and Polycom desk phones: they show up by themselves and set themselves up',
    'Each person gets an extension number, like 101', 'Internal calling between extensions, free inside the office',
    'Ring groups: "Front desk" rings several phones, and the first to answer gets the call', 'Staff can also answer office calls in the Riyeser Link Chat app (My phone)',
    'Other desk phones and phone apps can be set up by hand', 'Owners and admins see and manage every phone from the Phones page in Riyeser Link Chat',
    'Comes with Riyeser Link Chat: no separate price'],
  pdf: ['Open and view any PDF, and make Riyeser PDF Plus your PDF app', 'Change the words in a PDF, add text, highlight, underline and strike through',
    'Fill in forms', 'Sign, tick, cross, add the date or a stamp (Approved, Paid, Received…)', 'Draw, boxes, circles, lines and arrows for marking up drawings',
    "White-out, and Redact that removes what's underneath for good", 'Combine PDFs, reorder, rotate, delete, extract and split pages',
    'Page numbers and watermarks', 'Recognise the text in scanned pages', 'Make PDFs from pictures, Word and Excel, turn a PDF into Word, or save pages as pictures',
    'Compress PDF files (make them smaller)', 'Find words in a PDF'],
};
/** A ✓ checklist, in the same style as the Accounting Basics / Plus comparison. */
const inclList = (key) => `<ul class="edlist incl">${(INCLUDES[key] || []).map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`;
/** "What's included ▾" on the pricing page: opens the checklist under the program's name. */
const inclDetails = (key, name) => `<details class="incd"><summary>What's included</summary><div class="incd-in" aria-label="What ${esc(name)} includes">${inclList(key)}</div></details>`;

// ---------- screenshots: the real programs with a sample business (assets/shots, each also as -900.webp) ----------
// Taken with sample data only ("Coral Coast Trading (sample)", Riyeser Link Chat's "Sample Plumbing" demo): no real people or customers.
const SHOTS = {
  // the 10 Pro Tools Windows programs (content/protools.mjs)
  ...Object.fromEntries(Object.entries(PRO_INFO).map(([id, x]) => [id, x.shots.map(([f, w, h, cap]) => [f, w, h, `Riyeser ${id[0].toUpperCase()}${id.slice(1)}: ${cap}`, cap, h > w ? 'tall' : ''])])),
  central: [['central-home', 1280, 600, 'Riyeser Central home screen: a tile for each program with one live line (5 to file, 2 overdue, 3 today, Tue pay run), an Add a program tile, and reminders for overdue invoices, the pay run and online bookings', 'Home screen: your programs, each with what needs you'],
    ['central-home-dark', 1280, 600, 'The same Riyeser Central home screen in the dark look', 'The dark look'],
    ['central-welcome', 1280, 800, 'The Riyeser Central welcome screen: Just try it, no account needed, as the big choice, with Look around with a sample business and I already use Riyeser, sign in', 'Just try it: no account needed']],
  invoices: [['invoices-list', 1440, 675, 'Riyeser Invoices sales register listing open and overdue invoices for sample customers', 'Your invoices, with what is open and overdue'],
    ['invoices-invoice', 1440, 495, 'An overdue invoice in Riyeser Invoices with a part payment applied and buttons to download a PDF or receive a payment', 'An invoice with a part payment'],
    ['invoices-quote', 1032, 860, "An accepted quote, signed by the customer, with its valid-until date and buttons to make the invoice or a booking job", 'A quote the customer accepted'],
    ['invoices-country', 1280, 900, 'Riyeser Invoices: Check the settings for your country: Riyeser fills in the tax name and rate, tax number label, currency, financial year and date format as a starting point, every value editable, and nothing is saved until you confirm', "Your country's tax settings, to check and confirm"]],
  'accounting-basics': [['basics-dash', 1440, 900, 'Accounting Basics dashboard: income, expenses, cash at bank, money owed, overdue invoices and bills to pay', 'The dashboard'],
    ['basics-stock', 1440, 900, 'Accounting Basics stock items with categories, quantity on hand, average cost and sell price', 'Stock items with average cost'],
    ['basics-invoice', 1440, 495, 'An invoice in Accounting Basics with stock and labour lines, GST and a part payment', 'An invoice with GST'],
    ['basics-today', 1032, 900, "The Today screen: today's sales, money in this week, what customers owe, bills due, unpaid invoices and follow-ups due", 'Today, the home screen'],
    ['basics-lowstock', 1032, 900, 'Low stock list: items at or below their reorder level, how many to order and the supplier, with an Order these button', 'Low stock, ready to order'],
    ['basics-claim', 1032, 840, "A staff member's expense claim for fuel with the receipt, waiting for a manager to approve it as a bill owed to them or as already paid", 'An expense claim to approve'],
    ['accounting-country', 1280, 900, 'Accounting Basics: Check the settings for your country: Riyeser fills in the tax name and rate, tax number label, currency, financial year and date format as a starting point, every value editable, and nothing is saved until you confirm', "Your country's tax settings, to check and confirm"]],
  accounting: [['plus-dash', 1440, 900, 'Accounting Plus dashboard with income vs expenses by month, bank accounts and money owed', 'The dashboard'],
    ['plus-reconcile', 1440, 900, 'Bank reconciliation in Accounting Plus: tick each deposit and withdrawal that appears on the bank statement', 'Bank reconciliation'],
    ['plus-pnl', 1440, 900, 'Profit and Loss report in Accounting Plus with income, cost of sales and expenses', 'Profit & Loss'],
    ['plus-today', 1280, 900, "Accounting Plus Today screen: today's sales, money in this week, what customers owe, bills due, unpaid invoices and follow-ups due", 'Today, the home screen'],
    ['plus-lowstock', 1280, 900, 'Accounting Plus low stock list: items at or below their reorder level, how many to order and the supplier, with an Order these button', 'Low stock, ready to order'],
    ['plus-claim', 1280, 840, "A staff member's expense claim for fuel with the receipt, waiting for a manager to approve it as a bill owed to them or as already paid", 'An expense claim to approve'],
    ['plus-country', 1280, 900, 'Accounting Plus: Check the settings for your country: Riyeser fills in the tax name and rate, tax number label, currency, financial year and date format as a starting point, every value editable, and nothing is saved until you confirm', "Your country's tax settings, to check and confirm"]],
  pos: [['pos-till', 1440, 900, 'Riyeser POS till with product tiles by category, From Bookings on the top bar, and a current sale with Return / exchange and Pay', 'Selling at the till'],
    ['pos-signin', 1440, 900, 'The Riyeser POS sign-in screen: Cashier Login with a Till PIN pad that goes straight to the till, or Admin Login for the back office', 'Sign in: Cashier Login or Admin Login'],
    ['pos-return', 1440, 900, 'A return in Riyeser POS from a scanned receipt: choose how many come back, then pay back by cash, card or store credit, or Exchange it', 'Returns and exchanges, with store credit'],
    ['pos-reports', 1440, 900, 'Riyeser POS Sales reports for this month: net sales, GST on sales for the BAS, average sale, what to check, the GST summary and how people paid, with PDF and CSV downloads', 'Sales reports for any dates'],
    ['pos-sales', 1440, 900, "Riyeser POS Today screen: sales, GST collected, cash in drawer, sales by hour and best sellers", "Today's sales"],
    ['pos-card-waiting', 1280, 800, 'Riyeser POS card payment: Waiting for customer with the amount and a Cancel button, next to the on-screen practice terminal used in demo mode', 'Card payment: waiting for the customer'],
    ['pos-card-approved', 1280, 800, 'An approved card payment in Riyeser POS showing the card type, last 4 digits, auth code and reference, with the card slip and a Continue button', 'Card approved, with the card details'],
    ['pos-done', 1440, 472, 'A finished sale in Riyeser POS, paid in cash with the change to give, a New sale button, and print receipt or no receipt', 'Sale complete'],
    ['pos-card-totals', 1280, 800, "Close till in Riyeser POS: card sales, cash out on the card machine and card terminal totals by card type, with a box for the card machine's settlement total", 'Close till: card totals by card type'],
    ['pos-variants', 1280, 800, 'Riyeser POS variant picker: tap Classic Tee, pick the colour, and each size shows its price and how many are in stock', 'Sizes and colours: pick the variant'],
    ['pos-split', 1280, 800, 'Split the bill in Riyeser POS: by item for two guests, each with their own total, with evenly and by amount as the other choices', 'Split the bill'],
    ['pos-kitchen', 1280, 800, 'The Riyeser POS kitchen screen: orders by table for the kitchen and the bar, with notes like no onion, how long each has waited, and a Bump order button', 'The kitchen screen']],
  bookings: [['bookings-week', 1440, 900, 'Riyeser Bookings team schedule for the week: each day\'s bookings with the customer, service and staff member, and an unassigned online request', 'The week at a glance'],
    ['bookings-overview', 1440, 900, 'Riyeser Bookings Today at a glance: bookings today, upcoming, on site and unassigned, an online request that needs a person, and today\'s list with each status', 'Today at a glance'],
    ['bookings-day', 1440, 900, 'Riyeser Bookings day view: a column for each staff member, travel time before call-outs, hours they don\'t work shaded, and an Unassigned column for requests', 'The day, person by person'],
    ['bookings-new', 1440, 900, 'New booking in Riyeser Bookings: choose the service, tap a day, then a free time for each person, or Anyone free, with a summary and price guide', 'New booking: a day, then a free time'],
    ['bookings-onsite', 940, 1055, 'The On site page for a visit: time on site with a Finish work button, and the job type\'s checklist being ticked off', 'On site: start, finish and the checklist'],
    ['bookings-signoff', 920, 620, "A customer's signature on the finished job: the job sheet is locked, with the job sheet PDF and an Invoice this job button", 'Signed off, with the job sheet'],
    ['bookings-sign-phone', 716, 1224, 'The customer signing the job sheet on a phone with a finger, then Sign and lock the job sheet', 'The customer signs on the phone', 'tall']],
  payroll: [['payroll-run', 1440, 630, 'A finished pay run in Riyeser Payroll: hours, gross pay, tax, super and net pay for each person, with payslip buttons', 'A pay run with payslips'],
    ['payroll-timesheets', 1440, 900, 'Riyeser Payroll, Enter timesheets: paid hours for each person, the pay period, Bulk Entry and a week grid of days and hours', 'Enter timesheets'],
    ['payroll-bulk', 1440, 900, 'Bulk Entry: a day of shifts for everyone, with a second shift for one person and a warning that a finish of 12:00 AM is the next morning', 'Bulk Entry: a day of shifts at once'],
    ['payroll-overtime', 1440, 900, 'Overtime and public holidays: daily and weekly overtime steps, day rates, night hours and public holiday rates, with a note that they are not paid until checked', 'Overtime and public holiday rules'],
    ['payroll-timeclock', 1440, 472, 'Riyeser Payroll time clock: staff tap their name to clock in or out', 'The time clock'],
    ['payroll-roster', 1280, 1143, "Riyeser Payroll roster: the week's shifts for each person, an open shift, hours and estimated wages, a button to publish it, and More for printing it or sending it as a WhatsApp or SMS text", 'The weekly roster'],
    ['payroll-roster-staff', 780, 1388, 'The published roster on a phone: the shifts for each day, with Print or PDF and WhatsApp / SMS text buttons', 'What staff see on a phone', 'tall'],
    ['payroll-roster-print', 1280, 800, 'The printed roster: a table of people and days with each shift, its area and the hours for the week', 'The roster, printed']],
  documents: [['documents-inbox', 1440, 900, 'Riyeser Documents Inbox in demo mode: an invoice scanned at the office printer with its suggested folder, Accounts, Suppliers, Pacific Hardware, 2026, and File it and Change buttons', 'The Inbox, with a suggested folder'],
    ['documents-search', 1440, 900, 'A search for "pacific" finds three invoices and a bank statement scanned at the office printer, with the matching words from inside the scan', 'Search finds words inside scans'],
    ['documents-folder', 1440, 900, 'The Accounts folder in the dark look, showing only scans sorted by name, with sub-folders for bank statements, expense claims, suppliers and tax', 'A department folder, scans only'],
    ['documents-scan-folders', 1440, 900, 'Settings, Scan folders: the network path for each department to type into the office printer, with Copy buttons', 'Scan folders for the office printer'],
    ['documents-access', 1440, 900, 'Settings, People & access: a level for each folder for everyone, managers, the accounts team and the payroll and HR team, with Payroll & HR locked', 'People & access for each folder'],
    ['documents-phone', 390, 844, 'Riyeser Documents in a narrow window like a phone: the Inbox with a fuel receipt, a contract and a signed job sheet', 'In a small window', 'tall']],
  link: [['link-chat', 1440, 900, 'Riyeser Link Chat demo in its dark look: pinned chats, channels and direct messages on the left, the jobs channel with messages, reactions and a shared job sheet, and your status at the top', 'Team chat'],
    ['link-phone', 600, 1298, 'Riyeser Link Chat on a phone in its dark look: pinned chats, channels and direct messages', 'On a phone', 'tall']],
  // Riyeser Central 1.13: every office-phone setting is in Control centre › Communications (no other app opens).
  'link-office': [['central-comms', 1280, 800, 'Riyeser Central Control centre, Communications: the office phones running on this PC, buttons for Phone settings, Add a desk phone, Check connections and Set up another site, and counts of extensions, desk phones online, ring groups and Do not disturb', 'The office phones, in Riyeser Central'],
    ['central-comms-add', 1280, 800, 'Communications, Add phone: a Yealink phone found on the network with the extension it will ring and Add, a phone added by hand by brand and MAC address, and several phones from a list or CSV', 'Add a phone: found, by hand or from a list'],
    ['central-comms-check', 1280, 800, 'Communications, Connection check: the phone system, internet, this PC\'s address and Windows Firewall each marked OK, and every desk phone with Ring it and Restart', 'Connection check, with Ring it']],
  estimate: [['estimate-list', 1440, 900, 'Riyeser Estimate in demo mode: a list of sample estimates for a roof, a fence, a bedroom, a bathroom and a living room, each with its status and quote', 'Your estimates, with their quotes'],
    ['estimate-plan', 1440, 900, 'Measuring a sample bathroom plan in Riyeser Estimate: the floor drawn over the plan after setting the scale, with the floor and wall areas worked out', 'Measure on a plan'],
    ['estimate-price', 1440, 900, 'Review the price in Riyeser Estimate: labour and materials worked out from the measurements, with rates, waste and amounts for a painting job', 'The price, from your measurements']],
  pdf: [['pdf-markup', 1280, 800, 'Riyeser PDF Plus with a site plan marked up: a red circle, an arrow, a note and a tick', 'Marking up a drawing'],
    ['pdf-tools', 1280, 800, 'The Riyeser PDF Plus Tools menu: convert, split, page numbers, watermark and compress PDF', 'More tools'],
    ['pdf-start', 1280, 800, 'The Riyeser PDF Plus start screen: Edit and sign, Fill a form, Combine, Split, Compress, Convert, Protect, Scan, Batch and Compare, with recent files', 'The start screen'],
    ['pdf-sign', 1280, 800, 'Riyeser PDF Plus with an APPROVED stamp dated today and a saved signature placed on a site plan, and the Sign menu: my signature, my initials and Ask someone to sign', 'Signatures and stamps'],
    ['pdf-ask-sign', 1280, 800, 'Ask someone to sign in Riyeser PDF Plus: placing a signature box and a date-signed box for Signer 1, before choosing who signs and sending it', 'Ask someone to sign']],
};
// Not lazy: there are only two to four small pictures, and lazy ones showed blank in full-page captures.
const shotImg = (up, [f, w, h, alt]) => `<img src="${up}assets/shots/${f}-900.webp" srcset="${up}assets/shots/${f}-900.webp ${w > 900 ? 900 : w}w, ${up}assets/shots/${f}.webp ${w}w" sizes="(max-width: 640px) 92vw, (max-width: 1000px) 46vw, 560px" width="${w}" height="${h}" alt="${esc(alt)}" decoding="async">`;
/** A small gallery; each picture opens bigger in the lightbox (no libraries). */
const gallery = (id, up) => { const list = SHOTS[id]; if (!list || list.length < 2) return ''; /* one picture: it's already at the top */ return `<section class="c blk gal-sec" id="screens">${shead('See it in use', 'The real program, filled in with a sample business. Click a picture to see it bigger.', 'Screenshots')}
  <div class="gal g${list.length % 3 ? 2 : 3}">${list.map((s) => `<figure${s[5] ? ` class="${s[5]}"` : ''}><button type="button" class="shot" data-full="${up}assets/shots/${s[0]}.webp" data-cap="${esc(s[4])}" aria-label="${esc(`See bigger: ${s[4]}`)}">${shotImg(up, s)}</button><figcaption>${esc(s[4])}</figcaption></figure>`).join('')}</div>
</section>
<dialog class="lightbox" id="lb" aria-label="Screenshot"><button type="button" class="lb-x" aria-label="Close">×</button><button type="button" class="lb-nav lb-prev" aria-label="Previous picture">‹</button><figure><img alt=""><figcaption></figcaption></figure><button type="button" class="lb-nav lb-next" aria-label="Next picture">›</button></dialog>
<script>(function(){var d=document.getElementById('lb');if(!d||!d.showModal)return;var b=[].slice.call(document.querySelectorAll('.gal .shot')),i=0,im=d.querySelector('img'),cap=d.querySelector('figcaption');
function show(n){i=(n+b.length)%b.length;var x=b[i];im.src=x.dataset.full;im.alt=x.querySelector('img').alt;cap.textContent=x.dataset.cap;d.querySelectorAll('.lb-nav').forEach(function(z){z.hidden=b.length<2})}
b.forEach(function(x,n){x.addEventListener('click',function(){show(n);d.showModal()})});
d.querySelector('.lb-x').addEventListener('click',function(){d.close()});d.querySelector('.lb-prev').addEventListener('click',function(){show(i-1)});d.querySelector('.lb-next').addEventListener('click',function(){show(i+1)});
d.addEventListener('click',function(e){if(e.target===d)d.close()});d.addEventListener('keydown',function(e){if(e.key==='ArrowLeft')show(i-1);if(e.key==='ArrowRight')show(i+1)});
d.addEventListener('close',function(){var x=b[i];if(x)x.focus()})})()</script>`; };
/** A Pro Tools program's page (content/protools.mjs): what it does, the price, how it works on its own, screenshots. */
function proToolBody(p, x, up) {
  const m = COLLECTION_PRICE.pro, list = COLLECTION_LIST.pro, first = SHOTS[p.id][0];
  const others = PRODUCTS.filter((o) => PRO_INFO[o.id] && o.id !== p.id).slice(0, 4);
  const own = [
    ['Runs on your Windows PC', 'Windows 10 or 11. It doesn\'t need Riyeser Central or any other Riyeser program.'],
    ['Your data stays with you', 'Kept on your PC, with an encrypted backup every day. Riyeser staff can\'t open your files.'],
    ['Updates itself', 'It checks once a day and asks before installing. A backup is made first.'],
    ['One Riyeser account', 'Sign in once to license it for your business. Use it free for 90 days first, no card.'],
    ...(['inspect', 'fleet', 'assets'].includes(p.id) ? [['On your team\'s phones', 'Turn on phone access and staff can use it on their phones over the office Wi-Fi. Only phones you add can get in.']] : []),
    ...(x.online ? [[p.id === 'sign' ? 'Signing online, kept private' : 'Sharing links, kept private', `${p.id === 'sign' ? 'Documents sent for signing' : 'Files you share'} are encrypted on your PC first. Riyeser's service only ever holds the encrypted copy and can't open it.`]] : []),
  ];
  return `<section class="rdev pro-tool"><div class="rwrap">
  <nav class="rcrumb" aria-label="Breadcrumb"><a href="${up}products.html">Products</a> › <a href="${up}pro/">Pro Tools</a> › <span aria-current="page">${esc(p.name)}</span></nav>
  <div class="rdev-in"><div><div class="rdev-name"><img src="${up}assets/apps/${p.logo}.png" alt="" width="72" height="72"><h1>${esc(p.name)}</h1></div>
    <p class="rdev-lead">${esc(x.h)}</p><p class="pt-lead">${esc(x.lead)}</p>
    <div class="pt-price">Included in <b>Pro Tools</b>: <b>${usd(m)}</b> per business/month, one subscription covering every Pro Tools application<a class="rstar" href="${up}pricing.html#founding" aria-label="Founding price">*</a> · ${PRICE.users_included} users included<small>With Invoices, Accounting Basics, PDF, Documents, Estimate and the other Windows programs. Extra users ${usd(PRICE.extra_user)} a month each · yearly: 10 months for 12 · Free for 90 days, no card. *Founding price for the first ${FOUNDING.places} businesses, for their first ${FOUNDING.months} months; then ${usd(list)} a month.</small></div>
    <div class="rctas"><a class="rbtn primary" href="https://github.com/${DOWNLOADS_REPO}/releases/download/${PRO_TOOLS_RELEASE.tag}/${p.file}">${WINDL}</a><a class="rbtn ghost" href="#screens">See it in use</a></div>
    <p class="pt-dlnote">${WINLOGO} Windows 10 and 11 · version ${esc(PRO_TOOLS_RELEASE.version)} · free for 90 days, no card or account. Windows may show "Windows protected your PC": choose <b>More info</b>, then <b>Run anyway</b>.</p></div>
    <div class="pt-hero">${shotImg(up, first)}</div></div>
</div></section>
<section class="c blk"><div class="pt-two"><div>${shead('What it does', '', 'Features')}<ul class="ticks">${x.feats.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
  <div class="pt-who"><h3>Good for</h3><p>${esc(x.who)}</p></div></div></section>
<section class="c blk">${shead('Works on its own', 'Each Pro Tool is its own program, with its own licence, data, backups and settings.', 'How it works')}
  <div class="pt-own">${own.map(([h, t]) => `<div><b>${esc(h)}</b><p>${esc(t)}</p></div>`).join('')}</div></section>
${gallery(p.id, up)}
<section class="c blk" style="padding-bottom:var(--s6)">${shead('More Pro Tools', '', '')}<div class="rgrid">${others.map((o) => productCard(o, up)).join('')}</div></section>`;
}

const freeInfo = (id) => { const f = FREE_INFO[id]; if (!f) return '';
  return `<div class="freeinfo"><div><b>Included free:</b> ${esc(f.inc)}</div>
    <div><b>Limits <span class="ii" title="${esc(f.lim ? 'The only limit on this free program' : 'No limits on this free program: no time limit, no card')}">ⓘ</span>:</b> ${f.lim ? `<span class="lim">${esc(f.lim)}</span>` : '<span class="nolim">No limits</span>'}${f.note ? ` <span class="muted">${esc(f.note)}</span>` : ''}</div>
    ${f.up ? `<div class="muted">${esc(f.up)}</div>` : ''}</div>`; };
// ---------- the feature register (content/features.mjs): status badges, comparisons and each program's facts ----------
for (const f of FEATURES) if (!STATUS[f[2]] || !FACTS[f[0]]) throw new Error(`features.mjs: unknown status or program in "${f[1]}"`);
/** "US$:basic/month" in a register cell -> "US$25/month" (every number from PRICE, never typed twice). */
const regText = (t) => String(t).replace(/US\$:(\w+)/g, (m, k) => { if (PRICE[k] == null) throw new Error(`features.mjs: no price ${k}`); return usd(PRICE[k]); });
const stBadge = (s) => `<span class="st ${STATUS[s].cls}">${STATUS[s].label}</span>`;
const yesNo = (v) => v === true ? '<span class="yn y"><span class="sr-only">Yes</span>✓</span>' : v === false ? '<span class="yn n"><span class="sr-only">No</span>—</span>' : esc(regText(v));
/** A two-column comparison table from the register (Basics vs Plus, Link vs Link Office). */
const compareTable = (rows, a, b, caption) => `<div class="ptable-wrap cmp-wrap" tabindex="0" role="region" aria-label="${esc(caption)}"><table class="ptable cmp stack"><caption class="sr-only">${esc(caption)}</caption>
  <thead><tr><th scope="col">Feature</th><th scope="col">${esc(a)}</th><th scope="col">${esc(b)}</th></tr></thead>
  <tbody>${rows.map(([f, x, y]) => `<tr><th scope="row">${esc(f)}</th><td data-label="${esc(a)}">${yesNo(x)}</td><td data-label="${esc(b)}">${yesNo(y)}</td></tr>`).join('')}</tbody></table></div>
<p class="cmp-note">From the <a class="more" href="BASE_UP_features.html">feature register</a>, checked against the programs on ${esc(CHECKED.date)}.</p>`;
const cmp = (up, ...args) => compareTable(...args).replace('BASE_UP_', up);
const ACC_CMP = (up) => cmp(up, COMPARE_ACCOUNTING, 'Accounting Basics', 'Accounting Plus', 'Accounting Basics compared with Accounting Plus');
const LINK_CMP = (up) => cmp(up, COMPARE_LINK, 'Riyeser Link Chat', 'Riyeser Link Office', 'Riyeser Link Chat compared with Riyeser Link Office');
/** A program's register rows as a table: feature, status, where, internet. */
const regRows = (rows) => `<div class="ptable-wrap reg-wrap" tabindex="0" role="region" aria-label="Features and their status"><table class="ptable reg stack"><thead><tr><th scope="col">Feature</th><th scope="col">Status</th><th scope="col">Runs on</th><th scope="col">Internet</th><th scope="col">Plan</th></tr></thead>
  <tbody>${rows.map(([, f, s, w, n, plan]) => `<tr><th scope="row">${esc(f)}</th><td data-label="Status">${stBadge(s)}</td><td data-label="Runs on">${w.length ? esc(w.map((x) => WHERE[x]).join(', ')) : '—'}</td><td data-label="Internet">${s === 'no' || s === 'planned' ? '—' : esc(NET[n])}</td><td data-label="Plan">${esc(plan)}</td></tr>`).join('')}</tbody></table></div>`;
/** "At a glance" on a program page: where it runs, the internet, the account, hardware, countries and version. */
const glance = (p, up) => { const f = FACTS[p.id]; if (!f) return '';
  // (the price is in the band at the top of the page, so it isn't repeated here)
  const rows = [['Runs on', f.runs], ['Internet', f.net], ['Riyeser account', f.account], ['Hardware', f.hw], ['Countries', f.countries], ['Version', `${f.version}, in release ${CHECKED.release}`]];
  return `<dl class="glance">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`; };
/** What a program can't do yet (planned and not supported rows), so nobody is surprised after buying. */
const notYet = (id) => { const rows = FEATURES.filter((f) => f[0] === id && (f[2] === 'planned' || f[2] === 'no' || f[2] === 'beta'));
  return rows.length ? `<ul class="notyet">${rows.map(([, f, s]) => `<li>${stBadge(s)} ${esc(f)}</li>`).join('')}</ul>` : ''; };
const progFaq = (id) => (PROG_FAQ[id] || []).length ? `<div class="faq">${PROG_FAQ[id].map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>` : '';
// Search titles (the brief's suggestions, used only where the claim is true: see the register).
const SEO_TITLE = {
  central: 'Free Business Dashboard for Windows – Riyeser Central', invoices: 'Invoicing Software for Small Business – Riyeser Invoices',
  'accounting-basics': 'Accounting Basics: Bookkeeping Software — Riyeser',
  accounting: 'Accounting Plus: Offline Accounting Software — Riyeser',
  bookings: 'Job Scheduling & Online Booking Software – Riyeser Bookings', estimate: 'Estimate: Construction Estimating & Takeoff — Riyeser',
  payroll: 'Payroll, Rostering & Timesheet Software – Riyeser Payroll', pos: 'Retail & Restaurant Point-of-Sale Software – Riyeser POS',
  link: 'Team Chat & Business Messaging – Riyeser Link Chat',
  documents: 'Document Management & OCR Software – Riyeser Documents', pdf: 'PDF Editor & Converter for Windows – Riyeser PDF Plus',
};
/** A meta description of at most ~158 characters, cut at a sentence or word. */
const metaDesc = (t) => { t = String(t).replace(/\s+/g, ' ').trim(); if (t.length <= 158) return t;
  const s = t.slice(0, 158); const dot = s.lastIndexOf('. '); return dot > 90 ? s.slice(0, dot + 1) : s.slice(0, s.lastIndexOf(' ')).replace(/[,:;]$/, '') + '…'; };
// Structured data (JSON-LD). Offers come from PRICE; no ratings or reviews (we have none to show).
// The site icon ("R." with the swoosh, from the wordmark): an SVG that turns white in dark browsers, PNG/ICO copies on a
// white rounded square (so they show on dark tabs too), sizes in multiples of 48 for Google, and a square one for iPhones.
// Browser tab icons (Phase 4). Generic pages: the Riyeser icon. A product's own pages (its page, help, download) and the
// Free Tools: that product's app icon from assets/tabs (16/32/48 .ico + 160px .png, made from the app logos). The
// home-screen icon (apple-touch-icon) always stays Riyeser's, so nothing installed changes identity.
const TAB_ICONS = new Set(readdirSync(join(ROOT, 'assets', 'tabs')).filter((f) => f.endsWith('.ico')).map((f) => f.slice(0, -4)));
const iconLinks = (up, mark = null) => (mark && TAB_ICONS.has(mark)
  ? `<link rel="icon" href="${up}assets/tabs/${mark}.ico" sizes="16x16 32x32 48x48"><link rel="icon" href="${up}assets/tabs/${mark}.png" type="image/png" sizes="160x160">`
  : `<link rel="icon" href="${up}assets/favicon.ico" sizes="16x16 32x32 48x48"><link rel="icon" href="${up}assets/favicon.svg" type="image/svg+xml">` +
    [48, 96, 144, 192].map((n) => `<link rel="icon" href="${up}assets/favicon-${n}.png" type="image/png" sizes="${n}x${n}">`).join('')) +
  `<link rel="apple-touch-icon" href="${up}assets/apple-touch-icon.png">`;
const markOf = (id) => { const p = PRODUCTS.find((x) => x.id === id); return p ? p.logo : null; };
const ORG = { '@type': 'Organization', '@id': 'https://riyeser.com/#org', name: 'Riyeser', url: 'https://riyeser.com/', logo: 'https://riyeser.com/assets/icon-512.png', email: 'info@riyeser.com' };
// Pricing page structured data: one Product per plan, so Google can show the price in search results. The owner chose
// to show the founding price, with the offer's limits (first 500 businesses, first 12 months, then the list price)
// written into the description. Comes from prices.mjs, so it follows every price change.
const pricingLd = () => PLANS.map((pl) => {
  const progs = pl.programs.map((m) => ({ basic: 'Accounting Basics', plus: 'Accounting Plus', calls: 'Riyeser Link Chat', as_built: 'As Built', pro_tools: 'the 10 Pro Tools programs' }[m]
    || ({ invoices: 'Invoices', pdf: 'PDF Plus', documents: 'Documents', estimate: 'Estimate', bookings: 'Bookings', payroll: 'Payroll', pos: 'POS' }[m]) || null)).filter(Boolean);
  const special = `Founding price: ${usd(pl.founding)} a month for the first ${FOUNDING.places} businesses, for their first ${FOUNDING.months} months, then ${usd(pl.price)} a month.`;
  return { '@type': 'Product', name: `Riyeser ${pl.name}`, brand: { '@type': 'Brand', name: 'Riyeser' }, url: 'https://riyeser.com/pricing.html',
    description: `${pl.name}: Windows business software${progs.length ? ` (${progs.join(', ')}${pl.id === 'pro' ? ', plus the 10 Pro Tools programs, coming soon' : ''})` : ''}, per business, 5 users included. ${special} Free for 90 days, no card needed.`,
    offers: { '@type': 'Offer', price: String(pl.founding), priceCurrency: 'USD', availability: 'https://schema.org/InStock', url: 'https://riyeser.com/pricing.html',
      description: special, seller: { '@id': 'https://riyeser.com/#org' },
      priceSpecification: { '@type': 'UnitPriceSpecification', price: String(pl.founding), priceCurrency: 'USD', unitText: 'month', referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON' } } } };
});
const crumbs = (list) => ({ '@type': 'BreadcrumbList', itemListElement: list.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `https://riyeser.com/${path}` })) });
const appLd = (p) => { const m = MOD[p.id]; const f = FACTS[p.id] || {};
  const offer = p.comesWith ? null : { '@type': 'Offer', price: m ? String(PRICE[m]) : '0', priceCurrency: 'USD', url: `https://riyeser.com/${m ? 'pricing.html' : `programs/${p.id}.html`}`,
    ...(m ? { priceSpecification: { '@type': 'UnitPriceSpecification', price: String(PRICE[m]), priceCurrency: 'USD', unitText: 'month', referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON' } } } : {}) };
  return { '@type': 'SoftwareApplication', name: p.name, applicationCategory: 'BusinessApplication', operatingSystem: p.id === 'link' ? 'Windows 10, Windows 11, web browser' : 'Windows 10, Windows 11',
    description: metaDesc(p.one), url: `https://riyeser.com/programs/${p.id}.html`, publisher: { '@id': 'https://riyeser.com/#org' }, ...(f.version ? { softwareVersion: f.version } : {}), ...(offer ? { offers: offer } : {}) }; };

// ---------- home page "See it in action": each program's real screen with a short guided tour ----------
// Each step points at a spot on a screenshot (x, y in % of that picture, picked by looking at it) with one plain line on
// what it does for the business (checked against INCLUDES and the help guides). A step can show another screenshot of
// the same program; the frame keeps the first one's shape and taller pictures are cut off at the bottom, so every spot
// must sit inside the first picture's height (checked below; `frame` picks another picture's shape). `prog` is the program page, `m` its PRICE key.
const DEMO = [
  { id: 'invoices', label: 'Invoices', prog: 'invoices', finder: ['invoices'],
    head: 'Send invoices and get paid.', ticks: ['Unlimited quotes, invoices and customers', 'Print or save any invoice as a PDF to attach to your email', 'Works on your PC, even with no internet'],
    steps: [['invoices-list', 28, 24, 'Make a quote or an invoice in a few clicks.'],
      ['invoices-quote', 65, 25, 'Customer said yes? Mark the quote accepted and make the invoice in one click.'],
      ['invoices-list', 76, 70, "See who's paid and who's overdue at a glance."],
      ['invoices-list', 64, 24, 'Record payments as they come in, even part payments.']] },
  { id: 'accounting', label: 'Accounting', prog: 'accounting-basics', m: 'basic', finder: ['accounting-basics', 'accounting'], frame: 'basics-dash',
    head: 'Know where your money is.', ticks: ['Quotes, invoices, bills and stock, with GST worked out', 'Order what\'s running low, and approve staff expense claims', 'Till sales from Riyeser POS land as paid invoices'],
    steps: [['basics-today', 62, 47, "Today: sales, money in, who to chase and who to call back."],
      ['basics-dash', 46, 31, 'Income, expenses and profit for the year, at a glance.'],
      ['basics-dash', 80, 52, 'Know who owes you money, and who you owe.'],
      ['basics-dash', 74, 13, 'Add an invoice, a bill or money in and out from the top.']] },
  { id: 'bookings', label: 'Bookings', prog: 'bookings', m: 'bookings', finder: ['bookings'],
    head: 'Every job and appointment, on one calendar.', ticks: ['Trades jobs, appointments or restaurant tables', 'On site: checklists, before and after photos, and the customer signs on screen', 'Invoice a finished job in one click'],
    steps: [['bookings-overview', 45, 30, "Today at a glance: what's on, who's on site, and what needs you."],
      ['bookings-week', 52, 42, "The week's bookings on one calendar: who's going, and where."],
      ['bookings-new', 42, 60, 'Book it: tap a day, then a free time for a person, or Anyone free.'],
      ['bookings-signoff', 13, 19, 'On site, the customer signs on screen and the job sheet locks.']] },
  { id: 'pos', label: 'POS', prog: 'pos', m: 'pos', finder: ['pos'],
    head: 'Sell at the counter. Your accounting records update automatically.', ticks: ['For retail shops, or cafés and restaurants with tables and kitchen dockets', 'Cash with the change worked out, or card on your own EFTPOS machine', 'Every sale lands in your books, with stock and GST updated'],
    steps: [['pos-till', 36, 33, 'Tap a product to sell it, or scan its barcode.'],
      ['pos-till', 85, 36, 'The sale adds up as you go. Hold it and come back later.'],
      ['pos-return', 50, 53, 'Returns and exchanges: refund by cash or card, or give store credit.'],
      ['pos-reports', 45, 53, 'Sales reports for any dates, with the GST summary for your BAS.']] },
  { id: 'payroll', label: 'Payroll', prog: 'payroll', m: 'payroll', finder: ['payroll'], frame: 'payroll-run',
    head: 'Pay day without the paperwork.', ticks: ['A weekly roster, published to staff, and a time clock with a 4-digit PIN', 'Weekly, fortnightly or monthly pay runs, with overtime and public holiday rates you set', 'Payslips with year-to-date totals, printed, emailed or saved as PDFs'],
    steps: [['payroll-roster', 27, 27, "Plan the week's roster, then publish it to staff."],
      ['payroll-timesheets', 55, 34, 'Hours land in timesheets: from the time clock, or Bulk Entry for everyone at once.'],
      ['payroll-run', 60, 40, 'Run pay with tax and super worked out for you.'],
      ['payroll-run', 73, 46, 'Payslips for everyone: print, email or save as PDFs.']] },
  { id: 'estimate', label: 'Estimate', prog: 'estimate', m: 'estimate', finder: ['estimate'], frame: 'estimate-list',
    head: 'Measure the job, send the quote.', ticks: ['Type in sizes, or measure on a plan, a photo or the map', 'Trade templates work out materials, waste and labour', 'One click makes the quote, ready for Riyeser Invoices'],
    note: 'Riyeser Estimate is priced on its own: it isn\'t part of any bundle.',
    steps: [['estimate-list', 30, 42, 'Every estimate in one list, with its status and quote.'],
      ['estimate-plan', 43, 80, 'Open a plan, set the scale, then draw: areas are worked out.'],
      ['estimate-plan', 86, 20, 'The totals update as you draw.'],
      ['estimate-price', 55, 51, 'Labour and materials priced from your measurements.']] },
  { id: 'link', label: 'Riyeser Link Chat', prog: 'link', m: 'calls', finder: ['link'], phone: 'link-phone', live: '/link/?demo',
    head: 'Your whole team, in one conversation.', ticks: ['Team chat on the PC, in the browser and on phones', `${STORAGE_GB.link} GB for files shared in chat`, 'Invite your team with one link'],
    steps: [['link-chat', 9, 32, 'A channel for each job, site or topic, plus direct messages.'],
      ['link-chat', 42, 32, 'Type Booking 12 or INV-1047 and it stands out.'],
      ['link-chat', 39, 71, `Share job sheets, photos and files (${STORAGE_GB.link} GB included).`]] },
  { id: 'documents', label: 'Documents', prog: 'documents', finder: ['documents'],
    head: 'Scan, file and find every office document.', ticks: ['Free forever', 'Scans from the office printer land in one Inbox', 'Search finds the words inside every scan'],
    steps: [['documents-inbox', 23, 38, 'Scans from the office printer land in the Inbox.'],
      ['documents-inbox', 84, 86, 'Each one gets a suggested folder: File it in one click.'],
      ['documents-search', 28, 58, 'Search finds the words inside every scan.'],
      ['documents-access', 29, 87, 'Choose who can see each folder, like Payroll & HR.']] },
  { id: 'pdf', label: 'PDF Plus', prog: 'pdf', finder: ['pdf'],
    head: 'Drawings and forms, done on the PC.', ticks: ['Convert to and from Word, Excel and images', 'Fill in forms, and Redact removes what is underneath for good', 'Reads the text in scanned pages'],
    steps: [['pdf-markup', 44, 70, 'Mark up drawings with circles, arrows and notes.'],
      ['pdf-markup', 58, 12, 'Sign, tick and date forms without printing.'],
      ['pdf-markup', 18, 12, 'Change the words in a PDF, or add your own.'],
      ['pdf-tools', 85, 33, 'Combine, split, convert to Word or compress.']] },
  { id: 'central', label: 'Central', prog: 'central', finder: ['central'],
    head: 'Start your day knowing exactly what needs doing.', ticks: ['Free forever', 'Each program shows what needs you: money owed, bookings, the next pay run', 'Try every program with a sample business'],
    steps: [['central-home', 15, 42, 'Every Riyeser program you have, one click away.'],
      ['central-home', 43, 49, 'Each program shows what needs you: money owed, today\'s bookings, the next pay run.'],
      ['central-home', 43, 69, 'Add a program: it installs and updates itself.'],
      ['central-home', 35, 87, 'Quiet reminders only when there\'s something to say.']] },
];
const SHOT_DIM = Object.fromEntries(Object.values(SHOTS).flat().map(([f, w, h, alt]) => [f, { w, h, alt }]));
for (const d of DEMO) {
  const first = SHOT_DIM[d.frame || d.steps[0][0]];
  for (const s of d.steps) {
    const k = SHOT_DIM[s[0]];
    if (!k) throw new Error(`DEMO ${d.id}: no screenshot ${s[0]} in SHOTS`);
    // the spot's height in the frame (taller pictures are cut at the frame's bottom)
    s.fy = s[2] * (k.h / k.w) / (first.h / first.w);
    if (k.h / k.w < first.h / first.w - 0.001 || s.fy > 94) throw new Error(`DEMO ${d.id}: ${s[0]} step falls outside the frame`);
  }
}
const demoTabOf = Object.fromEntries(DEMO.flatMap((d) => d.finder.map((f) => [f, d.id])));
/** The price line under a demo's name (every number from PRICE). */
const demoPrice = (d) => {
  const p = prog(d.prog);
  if (p.comesWith) return `<b>Comes with Riyeser Link Chat</b> · free for 90 days, then <b>${usd(PRICE[d.m])}</b> a month for all of ${esc(planName(d.m))}`;
  if (!d.m && MOD[d.prog]) d = { ...d, m: MOD[d.prog] };   // Invoices and PDF: Pro Tools now
  if (!d.m) return '<b class="free">Free</b> forever · no card, no time limit';
  return `<b class="ok">Free for 90 days${p.firstUse ? ' from first use' : ''}</b>, then <b>${usd(PRICE[d.m])}</b> a month for all of ${esc(planName(d.m))} · ${esc(inclOf(d.m)[0])}`;
};
// ---------- "Watch the demo": a short screen recording of each program (assets/videos/<id>.mp4 and a .webp poster) ----------
// Recorded from the real program filled in with the sample business, with captions and no sound. [seconds, title]
// The video and its poster only load when someone opens the player.
// Only recordings that still match the programs are listed. Taken off the pages after the November 2026 release (the
// programs' screens changed: the new "Riyeser" name and wordmark, PDF 0.26, POS 2.11, Link's new look), until they are
// recorded again: invoices, bookings, link, link-office, pdf (their files are kept in assets/videos). Riyeser Documents'
// screens didn't change. Payroll was recorded again for 2.8, in AUD (3 Dec 2026; ops/video/record-payroll.js). POS and
// Accounting were recorded again from version 2.13.1 with the demo business in AUD (6 Dec 2026; ops/video/record-pos.js,
// record-accounting.js); the Accounting video is shown on both Accounting pages, and its Plus-only screens say so.
const VIDEOS = {
  documents: [54, 'Riyeser Documents: file a scan from the office printer, search inside scans, and People & access'],
  pos: [54, 'Riyeser POS: open the till with a float, sell with GST worked out, take cash and give change, today\'s sales, and closing the till'],
  accounting: [43, 'Riyeser Accounting: the Today screen, an invoice with GST, Profit & Loss, and (in Accounting Plus) bank reconciliation and the BAS / GST summary'],
  payroll: [60, 'Riyeser Payroll: the roster, the time clock, Bulk Entry for a whole day of shifts, Finalise payroll, overtime and public holiday rules, and a pay run with payslips'],
};
// Which video each program page shows (both Accounting editions share one).
const videoOf = (id) => { const v = id === 'accounting-basics' ? 'accounting' : id; return VIDEOS[v] ? v : null; };
const mmss = (n) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
const videoBtn = (vid, up, cls = 'btn s') => (VIDEOS[vid] ? `<button type="button" class="${cls} vbtn" data-src="${up}assets/videos/${vid}.mp4" data-poster="${up}assets/videos/${vid}.webp" data-title="${esc(VIDEOS[vid][1])}" aria-haspopup="dialog">${PLAY} Watch the demo <span class="vlen">${mmss(VIDEOS[vid][0])}</span></button>` : '');
/** The video player (one per page): a modal dialog with the browser's own controls; Esc or × closes it and stops the video. */
const videoBox = () => `<dialog class="vbox" id="vbox" aria-labelledby="vbox-h"><div class="vbox-top"><h2 id="vbox-h">Demo</h2><button type="button" class="vbox-x" aria-label="Close the video">×</button></div>
<video controls playsinline preload="none" width="1280" height="800"></video><p class="vbox-note">No sound. A sample business.</p></dialog>
<script>(function(){var d=document.getElementById('vbox');if(!d)return;var v=d.querySelector('video'),h=document.getElementById('vbox-h'),x=d.querySelector('.vbox-x'),from=null;
function open(b){from=b;h.textContent=b.getAttribute('data-title');var s=b.getAttribute('data-src');if(v.getAttribute('src')!==s){v.poster=b.getAttribute('data-poster');v.src=s}
if(d.showModal)d.showModal();else d.setAttribute('open','');x.focus();var p=v.play();if(p&&p.catch)p.catch(function(){})}
function close(){if(d.close&&d.open)d.close();else{d.removeAttribute('open');v.pause()}}
d.addEventListener('close',function(){v.pause();if(from)from.focus()});
x.addEventListener('click',close);d.addEventListener('click',function(e){if(e.target===d)close()});
d.addEventListener('keydown',function(e){if(e.key==='Escape'){e.preventDefault();close();return}if(e.key!=='Tab')return;var f=[x,v],i=f.indexOf(document.activeElement);
if(e.shiftKey&&i<=0){e.preventDefault();f[f.length-1].focus()}else if(!e.shiftKey&&i===f.length-1){e.preventDefault();f[0].focus()}});
document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('.vbtn');if(b){e.preventDefault();open(b)}})})()</script>`;
function demoSection(up) {
  const img = (f, i, lazy, on, sizes) => { const k = SHOT_DIM[f];
    return `<img class="dm-img${on ? ' on' : ''}" data-k="${f}" src="${up}assets/shots/${f}-900.webp" srcset="${up}assets/shots/${f}-900.webp ${Math.min(900, k.w)}w, ${up}assets/shots/${f}.webp ${k.w}w" sizes="${sizes}" width="${k.w}" height="${k.h}" alt="${esc(k.alt)}"${lazy ? ' loading="lazy"' : ''} decoding="async">`; };
  return `<section class="demo" id="demo" aria-labelledby="demo-h"><div class="c">
  <div class="shead"><span class="eyebrow">Real screens</span><h2 class="h2" id="demo-h">See Riyeser in action</h2><p class="sub">Real screens with a sample business. Pick a program.</p></div>
  <div class="dm-tabs" role="tablist" aria-label="Programs">${DEMO.map((d, i) => `<button type="button" role="tab" id="dm-t-${d.id}" aria-controls="dm-p-${d.id}" aria-selected="${i === 0}" tabindex="${i ? -1 : 0}" data-id="${d.id}"><img src="${up}assets/apps/${d.prog}.png" alt="" width="28" height="28">${esc(d.label)}</button>`).join('')}</div>
  ${DEMO.map((d, i) => { const p = prog(d.prog); const shots = [...new Set(d.steps.map((s) => s[0]))]; const k0 = SHOT_DIM[d.frame || shots[0]];
    const start = d.m ? `<a class="btn p" href="${BUY_LINK(d.m, false)}">Start your free trial</a>` : `<a class="btn p" href="${dl(p, up)}">${WINLOGO} ${MOD[d.prog] ? 'Try free for 90 days' : 'Download free'}</a>`;
    return `<div class="dm-panel" role="tabpanel" id="dm-p-${d.id}" aria-labelledby="dm-t-${d.id}" data-id="${d.id}">
    <div class="dm-stage">
      <div class="dm-shots${d.phone ? ' has-phone' : ''}">
        <div class="dm-win"><div class="dm-bar"><i></i><i></i><i></i><span><img src="${up}assets/apps/${(prog(d.win || p.comesWith || d.prog)).id}.png" alt="" width="18" height="18">${esc(prog(d.win || p.comesWith || d.prog).name)}</span></div>
          <div class="dm-scr" style="aspect-ratio:${k0.w} / ${k0.h}"><div class="dm-zoom">${shots.map((f, n) => img(f, n, i > 0 || n > 0, n === 0, d.phone ? '(max-width: 760px) 70vw, 600px' : '(max-width: 760px) 92vw, 760px')).join('')}
            ${d.steps.map((s, n) => `<span class="dm-hot${n === 0 ? ' on' : ''}${s[1] > 58 ? ' r' : ''}${s.fy > 55 ? ' up' : ''}" style="left:${s[1]}%;top:${+s.fy.toFixed(1)}%" data-x="${s[1]}" data-y="${+s.fy.toFixed(1)}" aria-hidden="true"><b></b><i>${n + 1}</i><em>${esc(s[3])}</em></span>`).join('')}</div></div></div>
        ${d.phone ? `<div class="dm-phone">${img(d.phone, 0, i > 0, true, '(max-width: 760px) 24vw, 180px').replace('dm-img on', 'dm-pimg')}</div>` : ''}
      </div>
      <div class="dm-ctl"><ol class="dm-steps">${d.steps.map((s, n) => `<li class="dm-step${n === 0 ? ' on' : ''}" data-k="${s[0]}"><button type="button"${n === 0 ? ' aria-current="step"' : ''}><span class="n">${n + 1}</span><span class="t">${esc(s[3])}</span><span class="dm-prog"><i></i></span></button></li>`).join('')}</ol>
        <button type="button" class="dm-pause" aria-label="Pause the tour"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="pa" d="M8 5v14M16 5v14"/><path class="pl" d="M7 5l12 7-12 7z"/></svg></button></div>
    </div>
    <div class="dm-info">
      <div class="dm-name"><img src="${up}assets/apps/${d.prog}.png" alt="" width="52" height="52"><div><h3>${esc(p.name)}</h3><span>${esc(p.tag)}</span></div></div>
      <p class="dm-head">${esc(d.head)}</p>
      <ul class="ticks">${d.ticks.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      <p class="dm-price">${demoPrice(d)}</p>${d.id === 'accounting' ? `<p class="dm-alt">Need full books, bank reconciliation and BAS? <a href="${up}programs/accounting.html">Accounting Plus</a> is ${usd(PRICE.plus)} a month.</p>` : ''}${d.note ? `<p class="dm-alt">${esc(d.note)}</p>` : ''}
      <div class="dm-btns">${start}${videoBtn(d.id, up)}<a class="btn s" href="${up}programs/${d.prog}.html">Learn more ${ARR}</a>${d.live ? `<a class="btn s dm-live" href="${d.live}">${PLAY} Try the live demo</a>` : ''}</div>
    </div>
  </div>`; }).join('')}
</div></section>
<script>(function(){var R=document.getElementById('demo');if(!R)return;
var tabs=[].slice.call(R.querySelectorAll('[role=tab]')),list=R.querySelector('[role=tablist]'),P=tabs.map(function(t){return document.getElementById(t.getAttribute('aria-controls'))});
var mm=function(q){return window.matchMedia&&matchMedia(q).matches},paused=mm('(prefers-reduced-motion: reduce)'),hold=0,seen=!('IntersectionObserver' in window),cur=0,step=0;
function state(){R.classList.toggle('play',!paused&&!hold&&seen&&!document.hidden);R.classList.toggle('paused',paused);P.forEach(function(p){var b=p.querySelector('.dm-pause');b.setAttribute('aria-label',paused?'Play the tour':'Pause the tour')})}
function go(s){var p=P[cur],st=p.querySelectorAll('.dm-step'),h=p.querySelectorAll('.dm-hot');step=(s+st.length)%st.length;var k=st[step].getAttribute('data-k');
for(var i=0;i<st.length;i++){st[i].classList.remove('on');h[i].classList.remove('on');st[i].querySelector('button').removeAttribute('aria-current')}
void p.offsetWidth;st[step].classList.add('on');h[step].classList.add('on');st[step].querySelector('button').setAttribute('aria-current','step');
[].forEach.call(p.querySelectorAll('.dm-img'),function(im){im.classList.toggle('on',im.getAttribute('data-k')===k)});zoom()}
/* phones: the picture is small, so it zooms in on the step's spot */
function zoom(){var p=P[cur],z=p.querySelector('.dm-zoom'),h=p.querySelectorAll('.dm-hot')[step],s=mm('(max-width: 760px)')?(p.querySelector('.has-phone')?1.7:1.9):1;
var c=function(v){return Math.min(0,Math.max(100-100*s,v))},x=c(50-s*h.getAttribute('data-x')),y=c(50-s*h.getAttribute('data-y'));
z.style.transform=s>1?'translate('+x+'%,'+y+'%) scale('+s+')':'';z.style.setProperty('--s',s)}
addEventListener('resize',function(){zoom()});
function sel(n,focus){cur=(n+tabs.length)%tabs.length;tabs.forEach(function(t,i){var on=i===cur;t.setAttribute('aria-selected',on);t.tabIndex=on?0:-1;P[i].hidden=!on});
var t=tabs[cur];if(list.scrollWidth>list.clientWidth){try{list.scrollTo({left:t.offsetLeft-(list.clientWidth-t.offsetWidth)/2,behavior:'smooth'})}catch(e){list.scrollLeft=t.offsetLeft}}
if(focus)t.focus();go(0)}
tabs.forEach(function(t,i){t.addEventListener('click',function(){sel(i)})});
list.addEventListener('keydown',function(e){var k=e.key,n=k==='ArrowRight'||k==='ArrowDown'?cur+1:k==='ArrowLeft'||k==='ArrowUp'?cur-1:k==='Home'?0:k==='End'?tabs.length-1:null;if(n===null)return;e.preventDefault();sel(n,true)});
P.forEach(function(p){[].forEach.call(p.querySelectorAll('.dm-step button'),function(b,i){b.addEventListener('click',function(){go(i)})});
[].forEach.call(p.querySelectorAll('.dm-prog i'),function(x){x.addEventListener('animationend',function(){if(x.closest('.dm-step.on'))go(step+1)})});
p.querySelector('.dm-pause').addEventListener('click',function(){paused=!paused;state()});
var stage=p.querySelector('.dm-shots');stage.addEventListener('click',function(){paused=!paused;state()});
p.addEventListener('mouseenter',function(e){if(mm('(hover: hover)')){hold++;state()}});p.addEventListener('mouseleave',function(){if(mm('(hover: hover)')){hold=Math.max(0,hold-1);state()}});
p.addEventListener('focusin',function(e){var v=false;try{v=e.target.matches(':focus-visible')}catch(x){}if(!v)return;p.dataset.f||(p.dataset.f=1,hold++);state()});p.addEventListener('focusout',function(e){if(!p.contains(e.relatedTarget)&&p.dataset.f){delete p.dataset.f;hold=Math.max(0,hold-1);state()}})});
if(!seen)new IntersectionObserver(function(es){seen=es[0].isIntersecting;state()},{threshold:.3}).observe(R);
document.addEventListener('visibilitychange',state);
function fromHash(){var m=/^#demo-([\\w-]+)$/.exec(location.hash),i=m?tabs.map(function(t){return t.getAttribute('data-id')}).indexOf(m[1]):-1;if(i>=0){sel(i);R.scrollIntoView()}}
sel(0);fromHash();addEventListener('hashchange',fromHash);state();})();</script>
${videoBox()}`;
}
/** Phones: a small "Start free" bar once the hero has scrolled away (closed with ×, for this visit). */
const MBAR = `<div class="mbar" id="mbar" hidden><span><b>Riyeser</b><small>Free tools forever · paid programs free for 90 days</small></span><a class="btn p sm" href="/link/?signup">Start free trial</a><button type="button" class="mbar-x" aria-label="Close">×</button></div>
<script>(function(){var b=document.getElementById('mbar'),h=document.querySelector('.hero4');if(!b||!h||!('IntersectionObserver' in window))return;var x=false;try{x=sessionStorage.getItem('mbar-x')==='1'}catch(e){}if(x)return;
var past=false,foot=false,f=document.querySelector('footer');function show(){var on=past&&!foot&&!x&&matchMedia('(max-width: 760px)').matches;b.hidden=!on;document.body.classList.toggle('has-mbar',on)}
new IntersectionObserver(function(es){past=!es[0].isIntersecting&&es[0].boundingClientRect.top<0;show()}).observe(h);
if(f)new IntersectionObserver(function(es){foot=es[0].isIntersecting;show()}).observe(f);
b.querySelector('.mbar-x').addEventListener('click',function(){x=true;try{sessionStorage.setItem('mbar-x','1')}catch(e){}show()});addEventListener('resize',show)})();</script>`;
// No single "from" price: each paid program shows its own price next to its name.
const PAID_HEAD = 'Free for 90 days, then:';
rmSync(OUT, { recursive: true, force: true });
// Help guides: Getting started first, then the programs in the site's order (free A to Z, then paid A to Z).
const guidesFor = (o) => helpGuides(o).filter((g) => ASBUILT || g.id !== 'services')
  .sort((a, b) => (a.id === 'start' ? -1 : b.id === 'start' ? 1 : ORDER.indexOf(a.id) - ORDER.indexOf(b.id)));
const PROGRAMS = ALL_PROGRAMS.filter((p) => ASBUILT || p.id !== 'services');
const prog = (id) => ALL_PROGRAMS.find((p) => p.id === id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Download buttons go to riyeser.com/download/<program>.html, which counts the download (the "download" function, for
// Riyeser HQ's real numbers) and hands off to the newest installer on GitHub (see the download pages below).
const dl = (p, up = '') => (p.file ? `${up}download/${p.id}.html` : p.link ? p.link : `mailto:${EMAIL}?subject=${encodeURIComponent(`Early access: ${p.name}`)}`);
const appImg = (id, up, cls = '') => `<img class="appicon i-${id}${cls ? ` ${cls}` : ''}" src="${up}assets/apps/${id}.png" alt="" width="80" height="80">`;
const iconBox = (p, up = '') => `<div class="icon i-${p.id}"><img src="${up}assets/apps/${p.id}.png" alt="" width="80" height="80"></div>`;
// Riyeser Free Tools (/tools/): nine tools that run in the web browser on any device. Not Windows programs, but each
// is listed on its own next to the free programs (Programs menu, All programs page, home page row and footer).
// Nothing to install, no account, nothing uploaded. Icons: assets/apps/tool-<id>.png.
const WEB_TOOLS = [
  { id: 'qr', name: 'Riyeser QR', short: 'QR Codes', tag: 'Menus, Wi-Fi, websites and contacts', card: 'QR codes for websites, menus, Wi-Fi and contacts. PNG, SVG or JPG, never expire.' },
  { id: 'pdf', name: 'Riyeser PDF', short: 'PDF', tag: 'Free PDF viewer', card: 'Open and read PDFs: zoom, find text, copy words, print and save. Nothing is uploaded.' },
  { id: 'convert', name: 'Riyeser Convert', short: 'Convert', tag: 'PDF to Word, photos to JPG', card: 'PDF to Word, Word to PDF, Word tables to CSV, photos to JPG or PDF, and Excel to CSV.' },
  { id: 'calc', name: 'Riyeser Calc', short: 'Calc', tag: 'Tax, margin, markup and loans', card: 'Sales tax, VAT and GST, margin, markup, discount and loan calculators for any country.' },
  { id: 'notes', name: 'Riyeser Notes', short: 'Notes', tag: 'Notes, minutes and checklists', card: 'Notes, meeting minutes and checklists that save automatically, with backup and export.' },
  { id: 'tasks', name: 'Riyeser Tasks', short: 'Tasks', tag: 'To-dos, due dates and repeats', card: 'Plan the day with due dates, priorities, checklists and repeating tasks.' },
  { id: 'scan', name: 'Riyeser Scan', short: 'Scan', tag: 'Phone camera to PDF', card: 'Scan paper with your phone camera, straighten pages and save a PDF.' },
  { id: 'templates', name: 'Riyeser Templates', short: 'Templates', tag: 'Letters, minutes and safety forms', card: 'Letters, meeting minutes and safety forms. Fill in and download Word or PDF.' },
  { id: 'image', name: 'Riyeser Image', short: 'Image', tag: 'Resize, crop and compress photos', card: 'Resize, crop, rotate and compress photos, one at a time or in a batch.' },
].map((t) => ({ ...t, href: `/tools/${t.id}/`, icon: `tool-${t.id}` }));
const toolImg = (t, up, cls) => `<img class="appicon${cls ? ` ${cls}` : ''}" src="${up}assets/apps/${t.icon}.png" alt="" width="80" height="80">`;
// Each free tool listed in full like a program: icon, name, one line and "Free".
const toolsMenu = (up) => WEB_TOOLS.map((t) => `<a href="${t.href}" target="_blank" rel="noopener">${toolImg(t, up, 'mi')}<span>${esc(t.short)}<small>${esc(t.tag)}</small><em class="mprice free">Free</em></span></a>`).join('');
const toolCard = (t, up) => `<a class="card pcard2" href="${t.href}" target="_blank" rel="noopener"><div class="icon"><img src="${up}assets/apps/${t.icon}.png" alt="" width="80" height="80"></div><h3>${esc(t.short)}</h3><p>${esc(t.card)}</p>
<div class="cfoot"><span class="cp"><b class="free">Free</b></span><span class="more">Open ${ARR}</span>
<small class="cq">Use online or install · any device</small></div></a>`;
// Small inline icons for buttons (no emoji, so they look the same on every PC).
const svg = (d, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const DL = svg('<path d="M12 4v11"/><path d="M7 10.5l5 5 5-5"/><path d="M5 20h14"/>');
const ARR = svg('<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>', 'arr');
const WIN = svg('<path d="M3 5.5l7.5-1v7H3z"/><path d="M12.5 4.2L21 3v8.5h-8.5z"/><path d="M3 13h7.5v7L3 19z"/><path d="M12.5 13H21v8l-8.5-1.2z"/>');
const PLAY = svg('<path d="M7 5l12 7-12 7z"/>');
const MAIL = svg('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/>');
const SEARCH = svg('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>');
const BOOK = svg('<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/>');
// Line icons (outlined, like the sample layouts). Each is the inside of a 24×24 SVG.
const LI = {
  pos: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M7 20h10M12 16v4M7 8h4M7 11h7"/>',
  central: '<rect x="2.5" y="3.5" width="19" height="13" rx="2"/><path d="M8 20.5h8M12 16.5v4"/><path d="M10 13V7h2.6a1.8 1.8 0 0 1 0 3.6H10M12.4 10.6L14.4 13"/>',
  'accounting-basics': '<rect x="4.5" y="2.5" width="15" height="19" rx="2"/><rect x="7" y="5" width="10" height="4" rx=".8"/><path d="M8 12.5h.01M12 12.5h.01M16 12.5h.01M8 15.5h.01M12 15.5h.01M16 15.5h.01M8 18.5h.01M12 18.5h.01M16 18.5h.01"/>',
  accounting: '<ellipse cx="15" cy="6" rx="6" ry="2.5"/><path d="M9 6v4c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V6"/><path d="M21 10v4c0 1.4-2.7 2.5-6 2.5"/><ellipse cx="9" cy="14" rx="6" ry="2.5"/><path d="M3 14v4c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-4"/>',
  payroll: '<rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/><path d="M7.5 13h.01M12 13h.01M16.5 13h.01M7.5 16.5h.01M12 16.5h.01M16.5 16.5h.01"/>',
  documents: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12.5" cy="13.5" r="2.6"/><path d="M14.5 15.5l2 2"/>',
  pdf: '<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><path d="M14 2.5V8h5.5"/><path d="M7.5 17v-4h1.3a1.2 1.2 0 0 1 0 2.4H7.5M11.5 13v4h.9a2 2 0 0 0 0-4zM16.8 13h-1.9v4M14.9 15h1.6"/>',
  services: '<path d="M3 17.5h18"/><path d="M5 17.5a7 7 0 0 1 14 0"/><path d="M10 10.8V8a2 2 0 0 1 4 0v2.8"/><path d="M4 17.5v2h16v-2"/>',
  retail: '<path d="M3.5 9.5l1.5-5h14l1.5 5"/><path d="M3.5 9.5a2.2 2.2 0 0 0 4.3 0 2.2 2.2 0 0 0 4.2 0 2.2 2.2 0 0 0 4.2 0 2.2 2.2 0 0 0 4.3 0"/><path d="M5 11.5v9h14v-9"/><path d="M10 20.5v-5h4v5"/>',
  practice: '<rect x="4.5" y="2.5" width="15" height="19" rx="2"/><rect x="7" y="5" width="10" height="4" rx=".8"/><path d="M8 12.5h.01M12 12.5h.01M16 12.5h.01M8 15.5h.01M12 15.5h.01M16 15.5h.01M8 18.5h.01M12 18.5h.01M16 18.5h.01"/>',
  trades: '<path d="M3 17.5h18"/><path d="M5 17.5a7 7 0 0 1 14 0"/><path d="M10 10.8V8a2 2 0 0 1 4 0v2.8"/><path d="M4 17.5v2h16v-2"/>',
  rocket: '<path d="M5 15c-1.5 1.5-2 4.5-2 4.5s3-.5 4.5-2"/><path d="M14.5 4.5c2-1.5 5-2 6-1.5.5 1 0 4-1.5 6l-6.5 6.5-4.5-4.5z"/><path d="M8 11.5H4.5l2.5-3.5h4M12.5 16v3.5l3.5-2.5v-4"/><circle cx="16" cy="8" r="1.4"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 12.5l9 5 9-5"/><path d="M3 16.5l9 5 9-5"/>',
  download: '<path d="M12 3.5v11"/><path d="M7 10l5 5 5-5"/><path d="M4 19.5h16"/>',
  monitor: '<rect x="2.5" y="3.5" width="19" height="13" rx="2"/><path d="M8 20.5h8M12 16.5v4"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  cafe: '<path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3.5v2.5M12 3.5v2.5"/><path d="M3.5 21.5h14"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4.4 4-6.8 8-6.8s7.2 2.4 8 6.8"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/><path d="M8 14l2.5 2.5L16 12"/>',
  briefcase: '<rect x="2.5" y="7" width="19" height="13" rx="2"/><path d="M8.5 7V5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v2"/><path d="M2.5 12.5h19"/><path d="M11 12.5v2h2v-2"/>',
  nodes: '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M10.8 7.2L6.2 15.8M13.2 7.2l4.6 8.6M7.5 18h9"/>',
  pc: '<rect x="2.5" y="3.5" width="19" height="13" rx="2"/><path d="M8 20.5h8M12 16.5v4"/><path d="M8.5 10l2.5 2.5 4.5-4.5"/>',
  shield: '<path d="M12 2.5l8 3v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6z"/><path d="M8.5 12l2.5 2.5 4.5-4.5"/>',
  devices: '<rect x="2" y="4" width="14" height="10" rx="1.6"/><path d="M5.5 18h7M9 14v4"/><rect x="16.5" y="9" width="5.5" height="11" rx="1.3"/><path d="M19.2 17.5h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  headset: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="2.5" y="13.5" width="4.5" height="6.5" rx="1.5"/><rect x="17" y="13.5" width="4.5" height="6.5" rx="1.5"/><path d="M19.5 20c0 1.4-1.6 2-4 2h-2"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.7 2.7L16 9.7"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
};
const li = (k, cls = 'li') => svg(LI[k] || LI.layers, cls).replace('stroke-width="2.2"', 'stroke-width="1.7"');
const WINLOGO = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M2.5 4.6l8-1.1v7.9h-8zM11.6 3.4L21.5 2v9.4h-9.9zM2.5 12.6h8v7.9l-8-1.1zM11.6 12.6h9.9V22l-9.9-1.4z"/></svg>';
const WINDL = `${WINLOGO} Download for Windows`;
// Blue swooshes for the right-hand side of each page's top band.
const SWOOSH = `<svg class="swoosh" viewBox="0 0 600 300" preserveAspectRatio="xMaxYMid slice" aria-hidden="true"><defs><linearGradient id="sw1" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#7fb0ff"/><stop offset="1" stop-color="#2f7bff"/></linearGradient><linearGradient id="sw2" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#2f7bff"/><stop offset="1" stop-color="#0846d8"/></linearGradient></defs>
<path d="M330 300C380 170 450 60 600 40V0H560C430 20 340 150 270 300z" fill="#bcd5ff" opacity=".7"/><path d="M420 300C460 190 520 110 600 95V40C470 60 390 170 340 300z" fill="url(#sw1)" opacity=".85"/><path d="M500 300C530 230 565 185 600 170V95C530 115 470 200 430 300z" fill="url(#sw2)"/></svg>`;
const bandHero = ({ eyebrow, title, lead, img = '', up = '', extra = '' }) => `<div class="band-hero">${img ? `<img class="bgimg" src="${up}assets/photos/${img}" alt="">` : SWOOSH}<div class="c"><div class="inner">${eyebrow ? `<span class="eyebrow">${eyebrow}</span>` : ''}<h1>${title}</h1>${lead ? `<p class="lead">${lead}</p>` : ''}${extra}</div></div></div>`;
// The industries: real photos, and only what the programs really do.
const INDUSTRIES = [
  { id: 'retail', name: 'Retail & shops', icon: 'retail', photo: 'team-warehouse.webp', short: 'Sales at the till, stock and reordering, and staff pay.',
    title: 'Retail & Shops', lead: 'Sell at the counter, keep stock under control and pay your staff, from one Windows PC.',
    h: 'Sales, stock and staff pay', p: 'Ring up sales on Riyeser POS, keep count of stock as it sells, and pay your team from their clock-in hours.',
    shot: 'accounting.webp', shotName: 'Riyeser Accounting', shotApp: 'accounting-basics', cta: ['accounting-basics', 'Explore Accounting Basics'],
    progs: [['pos', ['A till for retail: product tiles, barcode search and held sales', 'Print a receipt in one tap; close the till with cash and card totals', 'Manager PIN or card for voids, refunds and big discounts', 'Free for 90 days, no card']],
      ['accounting-basics', ['Every till sale lands as a paid invoice, with GST right', 'Stock with average cost, stocktakes, and purchase orders for what\'s running low', 'Free for 90 days, no card']],
      ['payroll', ['A weekly roster, published to staff on the time clock or as a WhatsApp text', 'Staff clock in and out with a 4-digit PIN', 'Timesheets flow straight into the pay run', 'Payslips with year-to-date totals, printed, emailed or saved as PDFs']],
      ['central', ['What\'s overdue, as soon as you open it', 'Today\'s bookings and the next pay run', 'Every Riyeser program one click away']]] },
  { id: 'accounting', name: 'Accounting practices', icon: 'practice', photo: 'team-office.webp', short: 'Keep client books and pay runs organised.',
    title: 'Accounting Practices', lead: "Keep every client's books, pay runs and paperwork organised, with one sign-in.",
    h: 'Client books, one sign-in', p: "Run a separate company file for each client, switch between them from the top of the screen, and see everyone's cash, money owed and profit on one page.",
    shot: 'accounting.webp', shotName: 'Riyeser Accounting Plus', shotApp: 'accounting', cta: ['accounting', 'Explore Accounting Plus'],
    progs: [['accounting', ['Several companies with one sign-in, and an overview of them all', 'Bank reconciliation, statement import and BAS / GST figures', 'Lock a period after the BAS is lodged', 'Quick access sets: Owner, Bookkeeper, Payroll officer, Read-only']],
      ['documents', ['Scans from the office printer land in one Inbox, with a suggested folder', 'Find any document by a word inside the scan', 'Lock folders like Payroll & HR to the people who need them']],
      ['pdf', ['Fill in and sign forms', 'Combine, split and reorder pages', 'Black out bank details before you send']]] },
  { id: 'trades', name: 'Trades & construction', icon: 'trades', photo: 'trades.webp', short: ASBUILT ? 'Track installations, inspections and handovers.' : 'Quotes, estimates, jobs and invoicing.',
    title: 'Trades & Construction', lead: 'Service mapping and inspections for trades and construction projects, with clear plans and on-site markups.',
    h: 'Service mapping and inspections', p: 'Map services on your plans as they go in, and carry out inspections with clear, marked-up drawings for the job.',
    shot: 'services-trace.webp', shotName: 'As Built', shotApp: 'services', cta: ['services', 'Explore As Built'], photoTall: 'team-site-plans.webp',
    ...(ASBUILT ? {} : { lead: 'Book jobs, mark up drawings and keep every site file in order, from one Windows PC.', h: 'Jobs, drawings and paperwork',
      p: 'Book jobs at the customer\'s address, give them to your team, invoice in one click, and mark up and sign site drawings and forms.',
      shot: 'pdf.webp', shotName: 'Riyeser PDF Plus', shotApp: 'pdf', cta: ['bookings', 'Explore Bookings'] }),
    progs: [['bookings', ['Jobs at the customer\'s address, given to your staff', 'A day view for every tradie, with no double-booking', 'On site: checklists, before and after photos, and the customer signs on screen', 'Invoice the job in one click when it\'s done']],
      ['estimate', ['Measure on a plan, a photo or the map', 'Trade templates with waste, pack sizes and your rates', 'One click makes the quote', 'Free for 90 days with the rest of Pro Tools']],
      ['services', ['Cables, pipes and ducts drawn on your PDF plans, end to end', 'Inspections, test results and photos on every item', 'Works with no signal on site; as-builts ready at handover']],
      ['pdf', ['Mark up drawings with clouds, arrows, boxes and stamps', 'Fill in and sign site forms', 'Read scanned drawings so they can be searched']],
      ['documents', ['A folder for every job, with quotes, job sheets and photos', 'Scan site paperwork at the office printer and file it in one click', 'Find any document by a word inside it']]] },
];
// Added for the home page's "Solutions for every business" (November 2026): simple pages from the same template,
// with only what the programs do today (content/features.mjs). photo: null = no real photo yet (an icon panel instead).
INDUSTRIES.push(
  { id: 'hospitality', name: 'Restaurants & hospitality', icon: 'cafe', photo: 'team-cafe.webp', short: 'Table bookings, the till and kitchen dockets, rosters and pay.',
    title: 'Restaurants & Hospitality', lead: 'Book tables, run the till and the kitchen dockets, and roster and pay your staff, from one Windows PC.',
    h: 'Tables, the till and the team', p: 'Take table bookings with party sizes checked, ring up orders on Riyeser POS with printed kitchen dockets, and pay your staff from their clock-in hours.',
    shot: 'pos-till.webp', shotName: 'Riyeser POS', shotApp: 'pos', cta: ['pos', 'Explore POS'],
    progs: [['bookings', ['Table bookings with party size and seats checked', 'See tonight at a glance, table by table', 'Customers shared with Riyeser POS']],
      ['pos', ['Restaurant setup: tables, kitchen dockets (printed) and takeaway', 'Cash with the change worked out, or card on your own EFTPOS machine', 'Manager PIN or card for voids, refunds and big discounts', 'Free for 90 days, no card']],
      ['payroll', ['A weekly roster, published to staff on the time clock or as a WhatsApp text', 'Staff clock in and out with a 4-digit PIN', 'Timesheets flow straight into the pay run']],
      ['accounting-basics', ['Every till sale lands as a paid invoice, with GST right', 'Stock with average cost and stocktakes', 'Free for 90 days, no card']]] },
  { id: 'sole-traders', name: 'Sole traders', icon: 'person', photo: 'hero-florist-900.webp', short: 'Free invoicing and everyday business tools.',
    title: 'Sole Traders', lead: 'Quote, invoice and get paid for free, and add a paid program only when you need it.',
    h: 'Simple tools to get paid', p: 'Send quotes and invoices with Riyeser Invoices, fill in and sign forms with Riyeser PDF Plus, and keep receipts and papers in Riyeser Documents, on your own PC. All three come with Pro Tools: ' + usd(COLLECTION_PRICE.pro) + ' a month (founding price, then ' + usd(COLLECTION_LIST.pro) + ') after a 90-day free trial.',
    shot: 'shots/invoices-list.webp', shotName: 'Riyeser Invoices', shotApp: 'invoices', shotW: 1440, shotH: 675, cta: ['invoices', 'Explore Invoices'],
    progs: [['central', ['Every Riyeser program one click away', 'Money owed to you as soon as you open it (with Accounting)', 'Free forever']],
      ['documents', ['Scan, file and find receipts and papers', 'Find any document by a word inside it', 'Free for 90 days, no card']],
      ['invoices', ['Unlimited quotes, invoices, customers and payments', 'Turn an accepted quote into an invoice in one click', 'Print or save any invoice as a PDF', 'Free for 90 days, no card']],
      ['pdf', ['Fill in and sign forms', 'Combine, split and reorder pages', 'Free forever']]] },
  { id: 'appointments', name: 'Appointment businesses', icon: 'calendar', photo: 'appointments-salon.webp', photoPos: '60% 35%', short: 'Staff calendars, online bookings and reminder emails.',
    title: 'Appointment Businesses', lead: 'Salons, studios and other businesses that work by appointment: every booking on one calendar, from one Windows PC.',
    h: 'Every appointment on one calendar', p: 'See each person\'s day and week with double-booking warnings, let customers book online from your website or your own riyeser.com booking page (beta), and send reminder emails the day before.',
    shot: 'shots/bookings-week.webp', shotName: 'Riyeser Bookings', shotApp: 'bookings', shotW: 1440, shotH: 900, cta: ['bookings', 'Explore Bookings'],
    progs: [['bookings', ['Day and week calendar with a column for each staff member', 'Warns you before double-booking a person', 'Reminder emails the day before (your own email settings)', 'Customers book online (beta: needs the internet and a Riyeser account)']],
      ['invoices', ['Invoice a booking in one click', 'Who owes you, and what is overdue', 'Free for 90 days, no card']],
      ['pos', ['Sell products at the counter', 'Every sale lands in your books with stock and GST updated', 'Free for 90 days, no card']]] },
  { id: 'professional', name: 'Professional services', icon: 'briefcase', photo: 'team-office.webp', short: 'Accounting, documents and team communications.',
    title: 'Professional Services', lead: 'Consultancies, agencies and offices: your books, your documents and your team\'s chat, organised.',
    h: 'Books, paperwork and your team', p: 'Keep full books with Accounting Plus, file and find every document in Riyeser Documents, and keep the team talking with Riyeser Link Chat.',
    shot: 'documents-inbox.webp', shotName: 'Riyeser Documents', shotApp: 'documents', cta: ['documents', 'Explore Documents'],
    progs: [['accounting', ['Bank reconciliation and bank statement import', 'Jobs (job costing) and monthly budgets', 'Every report: Balance Sheet, Trial Balance and more']],
      ['documents', ['Scans from the office printer land in one Inbox, with a suggested folder', 'Find any document by a word inside the scan', 'Lock folders to the people who need them']],
      ['link', ['Channels, private chats and direct messages', 'Files shared in chat', 'On the PC, in a web browser and on phones']],
      ['pdf', ['Fill in and sign forms', 'Black out details before you send']]] },
);
// Added with the 2026 redesign (Hotels & Resorts, IT & Technology): only what the programs do today. No photo yet.
INDUSTRIES.push(
  { id: 'hotels', name: 'Hotels & resorts', icon: 'cafe', photo: null, short: 'Restaurant and bar tills, staff rosters, team chat and the books.',
    title: 'Hotels & Resorts', lead: 'Run the restaurant and bar tills, roster and pay your staff, and keep the front desk, kitchen and offices in one team chat.',
    h: 'Tills, staff and the chat between them', p: 'Riyeser POS runs restaurant and bar tills with kitchen dockets, Payroll rosters and pays your team, and Riyeser Link Chat keeps every counter in the same conversation. Room reservations are not part of Riyeser: keep your current booking system for rooms.',
    shot: 'pos-till.webp', shotName: 'Riyeser POS', shotApp: 'pos', cta: ['pos', 'Explore POS'],
    progs: [['pos', ['Restaurant and bar setup: tables, kitchen dockets and takeaway', 'Named tills with floats and end-of-day totals', 'Manager PIN or card for voids, refunds and big discounts']],
      ['payroll', ['Rosters published to the time clock or as a WhatsApp text', 'Staff clock in and out with a 4-digit PIN', 'Pay runs, payslips and leave balances']],
      ['link', ['A channel each for reception, the kitchen and the bar', 'Direct messages between two people', 'On the PC, in a browser and on phones']],
      ['bookings', ['Table bookings with party sizes checked', 'Appointments for spa or activity staff', 'Reminder emails the day before']],
      ['accounting', ['Every till sale lands in your books with GST right', 'Bank reconciliation and budgets', 'Several companies under one sign-in']]] },
  { id: 'it', name: 'IT & technology', icon: 'monitor', photo: null, short: 'Quotes, jobs, invoicing and team chat for IT businesses.',
    title: 'IT & Technology', lead: 'Quote and invoice your work, book site visits, keep project paperwork organised and keep your team talking.',
    h: 'Jobs, invoices and your team', p: 'Book site visits and jobs in Riyeser Bookings, invoice them in one click, file contracts and documents in Riyeser Documents, and chat and call your team in Riyeser Link Chat.',
    shot: 'shots/link-chat.webp', shotName: 'Riyeser Link Chat', shotApp: 'link', shotW: 1440, shotH: 900, cta: ['link', 'Explore Link'],
    progs: [['bookings', ['Jobs at the customer\'s address, given to your staff', 'Checklists and photos on site, and the customer signs on screen', 'Invoice the job in one click']],
      ['link', ['Channels, private chats and direct messages', 'Files shared in chat', 'On the PC, in a web browser and on phones']],
      ['invoices', ['Quotes and invoices', 'Who owes you, and what is overdue']],
      ['documents', ['Contracts, quotes and project files in shared folders', 'Find any document by a word inside it']],
      ['accounting', ['Bank reconciliation, BAS/GST and jobs', 'Monthly budgets']]] },
);
// The redesign's icon and tile label for each industry.
{ const RI = { trades: ['hard', 'Construction & Trades'], hotels: ['hotel', 'Hotels & Resorts'], retail: ['store', 'Retail'], hospitality: ['cafe', 'Restaurants & Cafés'],
    professional: ['brief', 'Professional Services'], it: ['chip', 'IT & Technology'], 'sole-traders': ['users', 'Sole traders'], appointments: ['tag', 'Appointments'], accounting: ['grow', 'Accounting practices'] };
  for (const i of INDUSTRIES) [i.ricon, i.tile] = RI[i.id] || ['brief', i.name]; }
// The order on the home page, the menu and the footer.
{ const IND_ORDER = ['trades', 'hotels', 'retail', 'hospitality', 'professional', 'it', 'sole-traders', 'appointments', 'accounting'];
  INDUSTRIES.sort((a, b) => IND_ORDER.indexOf(a.id) - IND_ORDER.indexOf(b.id)); }
if (!ASBUILT) for (const i of INDUSTRIES) i.progs = i.progs.filter(([id]) => id !== 'services');
// ---------- home page (layout from the owner's reference, November 2026; Riyeser's own blue, logo and program icons) ----------
// Every line here is checked against content/features.mjs (the feature register) and prices.mjs.
// The four points on the hero card.
const HERO_POINTS = [
  ['nodes', 'Connected programs', 'Accounting, Invoices, Bookings, POS and Estimate share one company file.'],
  ['pc', 'Works on your PC without internet', 'The desktop programs run offline. <a href="UP_features.html">What needs internet</a>'],
  ['shield', 'Your data stays on your PC', 'Unless you choose to use online features.'],
  ['devices', 'Windows PC, phone and web', 'Riyeser Link Chat and online bookings work on phones and in a web browser too.'],
];
function homeHero(up) {
  return `<section class="hero4" aria-labelledby="hero-h"><div class="c">
  <div class="h4text">
    <span class="pill">Connected business software</span>
    <h1 id="hero-h">Your whole office.<br><span>Take it anywhere with you.</span></h1>
    <p class="lead">Accounting, payroll, invoicing, bookings, point of sale and team communications — all working together for your business.</p>
    <div class="ctas"><a class="btn p big" href="${up}downloads.html">${WINDL}</a><a class="btn s big" href="#demo">${PLAY} See how it works</a></div>
    <ul class="h4ticks"><li>${li('check', '')}Free business tools</li><li>${li('check', '')}Paid programs free for 90 days</li><li>${li('check', '')}No card needed</li></ul>
  </div>
  <div class="h4pic">
    <img src="${up}assets/photos/hero-trades.webp" srcset="${up}assets/photos/hero-trades-900.webp 900w, ${up}assets/photos/hero-trades.webp 1672w" sizes="(max-width: 900px) 100vw, 640px" alt="A tradie checking his phone on the back of his ute" width="1672" height="941" fetchpriority="high">
    <ul class="h4card">${HERO_POINTS.map(([ic, h, t]) => `<li><span class="ic">${li(ic, '')}</span><span><b>${esc(h)}</b><small>${t.replace('UP_', up)}</small></span></li>`).join('')}</ul>
  </div>
</div></section>`;
}
// The program strip under the hero: the program icons, each to its page (Accounting to the Basics / Plus comparison).
const STRIP = [['accounting', 'Accounting', 'programs.html#editions'], ['payroll', 'Payroll'], ['invoices', 'Invoices'], ['bookings', 'Bookings'], ['pos', 'POS'],
  ['estimate', 'Estimate'], ['link', 'Link Chat'], ['documents', 'Documents'], ['pdf', 'PDF Plus'], ['central', 'Central']];
const homeStrip = (up) => `<nav class="pstrip" aria-label="Riyeser programs"><div class="c"><div class="pstrip-in" tabindex="0" role="region" aria-label="Programs (scrolls sideways)"><ul>${STRIP.map(([id, label, href]) =>
  `<li><a href="${up}${href || `programs/${id}.html`}"><img src="${up}assets/apps/${id}.png" alt="" width="48" height="48">${esc(label)}</a></li>`).join('')}</ul></div></div></nav>`;
// An industry card: a real photo (or an icon panel where there's no photo yet), two lines and an arrow.
const solCard = (i, up) => `<a class="sol" href="${indLink(i, up)}">${i.photo ? `<img src="${up}assets/photos/${i.photo}" alt="" width="400" height="225" loading="lazy"${i.photoPos ? ` style="object-position:${i.photoPos}"` : ''}>` : `<span class="sol-ic" aria-hidden="true">${li(i.icon, '')}</span>`}
  <span class="sol-t"><h3>${esc(i.title)}</h3><p>${esc(i.short)}</p></span><span class="sol-go" aria-hidden="true">${ARR}</span></a>`;
const HOME_INDUSTRIES = ['trades', 'hospitality', 'retail', 'sole-traders', 'appointments', 'professional'];
const indLink = (i, up) => `${up}industries/${i.id}.html`;
// The Riyeser wordmark (assets/logo-wordmark.svg: "Riyeser." with the swoosh), drawn inline so the letters take the
// text colour (navy, or white on dark) and the swoosh the brand blue. logo-wordmark-light.svg is the white version.
const WORDMARK = (() => { const f = readFileSync(join(ROOT, 'assets', 'logo-wordmark.svg'), 'utf8');
  const vb = /viewBox="([^"]+)"/.exec(f)[1]; const [sw, word] = [...f.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
  return `<svg class="wm" viewBox="${vb}" aria-hidden="true" focusable="false"><path class="wm-sw" d="${sw}"/><path fill="currentColor" d="${word}"/></svg>`; })();
const logoLink = (up) => `<a class="logo" href="${up}index.html" aria-label="Riyeser">${WORDMARK}</a>`;
// The Riyeser Central window on the home page, drawn in HTML so it stays sharp at any size (sample figures).
const CI = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c.6-3.6 3-5.5 6-5.5s5.4 1.9 6 5.5M16 4.5a3 3 0 0 1 0 6M18 14.5c1.7.6 2.8 2.4 3 5.5"/>',
  invoice: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  folder: '<path d="M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
  pdf: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 17h.01"/>',
};
const ci = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${CI[k]}</svg>`;
const centralMock = (up) => `<div class="cmock-wrap" aria-label="Riyeser Central home screen" role="img"><div class="cmock">
  <div class="cm-side"><div class="cm-logo"><img src="${up}assets/apps/central.png" alt="">Riyeser Central</div>
    <span class="on">${ci('home')}Home</span><span>${ci('book')}Books</span><span>${ci('people')}Payroll</span><span>${ci('invoice')}Invoices</span><span>${ci('folder')}Documents</span><span>${ci('pdf')}PDF</span>
    <hr><span>${ci('key')}Licence</span><span>${ci('help')}Help</span></div>
  <div class="cm-main"><div class="cm-ctl"><i></i><i></i><i></i></div>
    <b class="cm-hi">Good morning.</b><small class="cm-sub">Your business at a glance in Riyeser Central.</small>
    <div class="cm-cards">
      <div><em class="k1">${ci('book')}</em><b>Books</b><small>$2,450 owed to you</small></div>
      <div><em class="k2">${ci('people')}</em><b>Payroll</b><small>Run payroll and manage staff</small></div>
      <div><em class="k3">${ci('pdf')}</em><b>PDF Plus</b><small>Fill in, sign and combine</small></div>
    </div>
    <div class="cm-act"><div class="cm-h"><b>Recent activity</b><span>View all ›</span></div>
      <div class="cm-row">${ci('invoice')}<span>Invoice INV-1047 created</span><small>Today, 10:24 AM</small></div>
      <div class="cm-row">${ci('people')}<span>Pay run for week ending 21 Nov prepared</span><small>Today, 9:17 AM</small></div>
      <div class="cm-row">${ci('pdf')}<span>Site plan level 2 signed</span><small>Yesterday, 4:32 PM</small></div>
    </div></div>
</div></div>`;
// The home page picture: the real Riyeser Central 1.6 home screen on a laptop, with two moments from Bookings and Invoices.
const heroShot = (up) => `<div class="hshot">
  <div class="lap"><div class="lap-scr"><img src="${up}assets/central-hero.webp" alt="Riyeser Central home screen: bookings, money owed, POS, payroll and PDF in one place, with recent activity and shortcuts" width="2560" height="1600" fetchpriority="high"></div><div class="lap-base"></div></div>
  <div class="hfloat f1"><img src="${up}assets/apps/bookings.png" alt="" width="40" height="40"><div><small>Riyeser Bookings</small><b>Jo Smith · 10:00 today</b><span>Hot water service · Confirmed</span></div></div>
  <div class="hfloat f2"><img src="${up}assets/apps/invoices.png" alt="" width="40" height="40"><div><small>Riyeser Invoices</small><b>INV-1047 paid</b><span class="ok">$880.00 received</span></div></div>
</div>`;
const winFrame = (up, app, name, img, alt, w = 1400, h = 900) => `<div class="win"><div class="bar"><img src="${up}assets/${app === 'logo' ? 'logo-r.png' : `apps/${app}.png`}" alt="">${esc(name)}<span class="ctl">${svg('<path d="M5 12h14"/>')}${svg('<rect x="5" y="5" width="14" height="14" rx="1"/>')}${svg('<path d="M6 6l12 12M18 6L6 18"/>')}</span></div><img src="${up}assets/${img}" alt="${esc(alt)}" width="${w}" height="${h}"></div>`;
/** Free programs, a heading, then the paid ones: grp(list, (items) => html, (title) => heading html).
    Riyeser Link Office (comesWith) is in the paid group right after Riyeser Link Chat, with "With Riyeser Link Chat" where a price would be. */
const grouped = (list, wrap, head) => [[FREE_HEAD, list.filter((p) => p.free)], [PAID_HEAD, list.filter((p) => !p.free)]]
  .filter(([, l]) => l.length).map(([t, l]) => head(t) + wrap(l)).join('');
// A program that comes with another (Riyeser Link Office with Riyeser Link Chat) has no price of its own: these say so and
// link to that program's row on the pricing page.
const withName = (p) => prog(p.comesWith).name;
const withHref = (p, up) => `${up}pricing.html#${p.comesWith}`;
const withShort = (p) => `With ${withName(p)}`;
/** A paid program's price, users included and extra-user price (all from PRICE). */
const priceTag = (p) => `<b>${usd(PRICE[MOD[p.id]])}</b> a month for all of ${esc(planName(MOD[p.id]))} · ${esc(inclLine(MOD[p.id]))}`;
/** A section heading: optional eyebrow, the title and an optional one-line summary (the same on every section). */
const shead = (title, sub = '', eyebrow = '') => `<div class="shead">${eyebrow ? `<span class="eyebrow">${esc(eyebrow)}</span>` : ''}<h2 class="h2">${esc(title)}</h2>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}</div>`;
const firstSentence = (t) => t.split(/(?<=\.)\s+/)[0];
/** A checklist card (program pages). With m (a PRICE key) it shows that price and the buy buttons. */
const includedCard = (key, name, m, up, cls = '') => `<div class="inclcard${cls ? ` ${cls}` : ''}"${m ? ` id="${key}"` : ''}><div class="ih"><b>${esc(name)}</b><span class="ihp">${m ? `<b>${usd(PRICE[m])}</b>/month for all of ${esc(planName(m))}` : '<b class="free">Free</b> forever'}</span></div>
  <small class="ihq">${m ? `${esc(inclLine(m))} · free for 90 days` : 'No time limit, no card, no user charges'}</small>${inclList(key)}${m ? buyBtns(m) : ''}</div>`;
/** The price card at the top of a program page. */
const heroPrice = (p, up) => { const m = MOD[p.id];
  if (p.comesWith) { const w = MOD[p.comesWith]; return `<div class="hprice with"><div class="hp-main"><b>Comes with ${esc(withName(p))}</b></div>
    <div class="hp-sub">No separate price. The Windows program is free to download, and it switches on when your business has ${esc(withName(p))} (${usd(PRICE[w])} a month, free for 90 days).</div>
    <a class="hp-plus" href="${withHref(p, up)}"><b>${esc(withName(p))}</b>: chat, calls, desk phones and this office phone system, ${usd(PRICE[w])}/month ${ARR}</a>${buyBtns(w)}</div>`; }
  if (m) return `<div class="hprice"><div class="hp-plan">Included in <b>Riyeser ${esc(planName(m))}</b>. One subscription per business, covering the applications in this plan.</div>
    <div class="hp-main"><b>${usd(PRICE[m])}</b><span>a month for all ${esc(planName(m))} programs, per business</span></div>
    <div class="hp-sub">${esc(foundingNote(m))}</div><div class="hp-sub">${esc(inclLine(m))}</div><div class="hp-sub">Paying yearly: ${usd(PRICE[m] * 10)} a year (saves ${usd(PRICE[m] * 2)} on 12 monthly payments)</div><div class="hp-sub">Prices in US dollars, before any local tax.</div><div class="hp-sub ok">${p.firstUse ? `90-day free trial from the first time you use it, then ${usd(PRICE[m])} a month for all ${esc(planName(m))} programs. No card` : '90-day free trial. No payment is required during your free trial'}</div>${buyBtns(m)}</div>`;
  const f = FREE_INFO[p.id] || {};
  return `<div class="hprice free"><div class="hp-main"><b>Free</b><span>forever</span></div>
    <div class="hp-sub">No time limit, no card, no user charges</div>${f.lim ? `<div class="hp-sub">Only limit: ${esc(f.lim)}</div>` : ''}${f.up ? `<div class="hp-sub">${esc(f.up)}</div>` : ''}${p.file ? `<div class="buybtns"><a class="btn p sm" href="${dl(p, up)}">${WINLOGO} Download free</a></div>` : ''}</div>`; };
// "Works with" on each program page: only links the programs really have (checked against INCLUDES and the industry pages).
const RELATED = {
  central: [['accounting-basics', 'Money owed and overdue invoices on your home screen'], ['payroll', 'Your last pay run on your home screen'], ['documents', 'Search the office\'s documents from your home screen']],
  invoices: [['accounting-basics', 'Opens the same company file when you need more'], ['bookings', 'Invoice a finished job in one click'], ['central', 'Your home screen for every program']],
  'accounting-basics': [['pos', 'Till sales land as paid invoices'], ['payroll', 'Pay runs brought into your books'], ['bookings', 'Invoice a finished job in one click']],
  accounting: [['pos', 'Till sales land as paid invoices'], ['bookings', 'Invoice a finished job in one click'], ['central', 'Money owed, on your home screen']],
  pos: [['accounting-basics', 'Every sale lands as a paid invoice'], ['bookings', 'Customers shared with the till'], ['central', 'Your home screen for every program']],
  bookings: [['invoices', 'Invoice a finished job in one click'], ['accounting-basics', 'Job invoices land in your books'], ['pos', 'Customers shared with the till']],
  estimate: [['invoices', 'Its quotes become invoices in one click'], ['bookings', 'An accepted quote becomes a job'], ['central', 'Installs it and keeps it up to date']],
  payroll: [['accounting-basics', 'Pay runs brought into your books'], ['central', 'Your last pay run on your home screen']],
  documents: [['central', 'Search the office\'s documents from your home screen'], ['pdf', 'Open in Riyeser PDF Plus: fill in, sign and edit a document']],
  link: [['central', 'Unread counts on your home screen'], ['invoices', 'Type INV-1047 and it stands out']],
  pdf: [['documents', 'Files and finds the office\'s PDFs, even scanned ones'], ['central', 'Your home screen for every program']],
};
// ---------- program pages: the owner's product layout (November 2026), in Riyeser's own blue ----------
// The hero: the program's icon and name, a two-line headline (h[1] in blue), a short description, "Try free for 90 days"
// (or "Download free") and "See it in action", three ticks, and the REAL program (assets/shots, a sample business) on a
// laptop drawn in CSS, over a photo of someone at work where one fits (assets/photos), else a soft blue shape.
// Every line and tick is checked against content/features.mjs (the feature register) and INCLUDES above.
const PH = {
  central: { h: ['Your home screen', 'for every program.'], shot: 'central-home',
    lead: 'Riyeser Central is the free home screen for your business. Every Riyeser program you have is one click away, each showing what needs you today, and Central installs and updates them for you.',
    ticks: ['Free forever', 'Installs and updates every program', 'Try every program with a sample business'] },
  documents: { h: ['Scan, file and find', 'every office document.'], shot: 'documents-inbox',
    lead: 'Scans from the office printer and uploads land in one Inbox, each with a suggested folder. File them in one click, then search the words inside every scan.',
    ticks: ['Free forever', 'A suggested folder for each document', 'Search inside scans'] },
  invoices: { h: ['Simple invoicing for', 'small businesses.'], shot: 'invoices-list', photo: 'hero-florist',
    lead: 'Quotes, invoices, customers and getting paid, on your own PC. Unlimited, with no time limit and no card.',
    ticks: ['Free forever', 'Quote to invoice in one click', 'Works offline on your PC'] },
  pdf: { h: ['Fill, sign and edit', 'PDFs on your PC.'], shot: 'pdf-markup',
    lead: 'Open, fill in, sign, combine and edit PDFs, even scanned ones, and mark up drawings. A Pro Tool: free for 90 days, no card.',
    ticks: ['Free forever', 'Fill in, sign and redact', 'Combine, split and compress'] },
  'accounting-basics': { h: ['Accounting made simple', 'for real business.'], shot: 'basics-dash', photo: 'team-office',
    lead: 'Quotes, invoices, bills, stock and expense claims for shops and sole traders, with your country\'s tax settings filled in for you to check and confirm.',
    ticks: ['Invoices, bills and stock', 'Country tax settings you confirm', 'Works offline on your PC'] },
  accounting: { h: ['Complete accounting', 'for growing business.'], shot: 'plus-dash', photo: 'team-office',
    lead: 'Everything in Accounting Basics, plus bank reconciliation, journals, jobs, budgets and the full set of reports, on your own PC.',
    ticks: ['Bank reconciliation (CSV import)', 'Balance Sheet, P&L and tax report', 'Works offline on your PC'] },
  bookings: { h: ['Bookings and job scheduling', 'made easy.'], shot: 'bookings-week', photo: 'appointments-salon', photoPos: '100% 20%',
    lead: 'Book trades jobs, appointments or restaurant tables on one calendar, sign jobs off on site, then invoice them in one click.',
    ticks: ['Staff calendars', 'On-site sign-off and photos', 'Invoice a job in one click'] },
  estimate: { h: ['Create accurate', 'estimates faster.'], shot: 'estimate-plan', photo: 'team-site-plans',
    lead: 'Measure the job on a plan, a photo or the map. Trade templates work out materials, waste and labour, and one click makes the quote.',
    ticks: ['Measure on plans, photos or the map', 'Trade templates with your rates', 'A quote in one click'] },
  pos: { h: ['Point of sale for', 'retail and hospitality.'], shot: 'pos-till', fit: 'cover', photo: 'hero-cafe-till',
    lead: 'A touch-friendly till for shops, cafés and restaurants: cash, or card on your own EFTPOS machine. Every sale goes straight into your books.',
    ticks: ['Retail or restaurant setup', 'Works offline at the counter', 'Every sale in your books'] },
  payroll: { h: ['Rosters and pay runs,', 'without the paperwork.'], shot: 'payroll-timesheets', photo: 'team-workshop',
    lead: 'Publish the roster, let staff clock in with a PIN, then run pay with payslips for everyone. Tax and super for Australia, New Zealand and Fiji, or enter your own country\'s brackets.',
    ticks: ['Rosters and a PIN time clock', 'Payslips as PDFs or by email', 'Unlimited employees'] },
  link: { h: ['Team chat', 'for your whole business.'], shot: 'link-chat', photo: 'team-site-laptop',
    lead: 'Channels for jobs and the office, and direct messages between your people and branches, on the PC, in the browser and on phones.',
    ticks: ['Channels and direct messages', 'PC, web browser and phones', `${STORAGE_GB.link} GB for shared files`] },
};
for (const [id, h] of Object.entries(PH)) if (!SHOT_DIM[h.shot]) throw new Error(`PH ${id}: no screenshot ${h.shot} in SHOTS`);
// Photos that have a 900-wide copy next to them.
const PHOTO_900 = new Set(['hero-florist', 'hero-trades', 'hero-cafe-till', 'hero-cafe-call']);
/** The right-hand side of a program page's hero: the real screenshot on a laptop, over a photo or a soft blue shape. */
const phVisual = (p, up) => { const h = PH[p.id]; const k = SHOT_DIM[h.shot];
  const photo = h.photo ? `<img class="ph-photo" src="${up}assets/photos/${h.photo}${PHOTO_900.has(h.photo) ? '-900' : ''}.webp" alt="" width="900" height="506" decoding="async"${h.photoPos ? ` style="object-position:${h.photoPos}"` : ''}>` : '<span class="ph-blob" aria-hidden="true"></span>';
  return `<div class="ph-vis${h.photo ? ' has-photo' : ''}">${photo}
    <div class="ph-lap"><div class="ph-scr${h.fit ? ` ${h.fit}` : ''}"><img src="${up}assets/shots/${h.shot}-900.webp" srcset="${up}assets/shots/${h.shot}-900.webp ${Math.min(900, k.w)}w, ${up}assets/shots/${h.shot}.webp ${k.w}w" sizes="(max-width: 900px) 88vw, 600px" width="${k.w}" height="${k.h}" alt="${esc(k.alt)}" fetchpriority="high"></div><div class="ph-base" aria-hidden="true"></div></div></div>`; };
/** Instead of demo videos: the program's real screenshots further down the page, and its step-by-step guide. */
const HELP_IDS = new Set(['accounting-basics', 'accounting', 'bookings', 'central', 'documents', 'estimate', 'invoices', 'link', 'payroll', 'pdf', 'pos']);
const seeItBtn = (p, up) => `<a class="btn s big" href="#screens">${IMG_IC} See screenshots</a>${videoOf(p.id) ? videoBtn(videoOf(p.id), up, 'btn s big') : ''}${HELP_IDS.has(p.id) ? `<a class="btn s big" href="${up}help/${p.id}.html">${BOOK_IC} Read the guide</a>` : ''}`;
const IMG_IC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>';
const BOOK_IC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19a2 2 0 0 0 2 2h13"/></svg>';
/** The main button in the hero: the 90-day trial (download), "Download free", or Link's account. */
const phStart = (p, up) => p.comesWith ? `<a class="btn p big" href="${dl(p, up)}">${WINDL}</a>`
  : p.free ? `<a class="btn p big" href="${dl(p, up)}">${WINLOGO} Download free</a>`
  : p.id === 'link' ? `<a class="btn p big" href="${BUY_LINK('calls', false)}">Try free for 90 days</a>`
  : `<a class="btn p big" href="${dl(p, up)}">${WINLOGO} Try free for 90 days</a>`;
const progHero = (p, up) => { const h = PH[p.id];
  return `<section class="hero phero ph2" aria-labelledby="ph-h"><div class="c">
  <div class="ph-text">
    <div class="ph-who">${appImg(p.id, up)}<span>${esc(p.name)}</span></div>
    <h1 id="ph-h">${esc(h.h[0])} <span>${esc(h.h[1])}</span></h1>
    <p class="lead">${esc(h.lead)}</p>
    <div class="ctas">${phStart(p, up)}${seeItBtn(p, up)}</div>
    <ul class="h4ticks">${h.ticks.map((t) => `<li>${li('check', '')}${esc(t)}</li>`).join('')}</ul>
    <p class="ph-fine">Windows 10 &amp; 11${p.id === 'link' ? ', web browsers and phones' : ''} · ${p.comesWith || p.id === 'link' ? 'Sign in with your Riyeser account' : p.free ? 'No account or card needed' : 'No account or card needed for the trial'} · <a href="${up}help/${p.id}.html">How to use it</a></p>
  </div>
  ${phVisual(p, up)}
</div></section>`; };
// Bookings: the key features as tiles (only what the register says it does; no reports screen, so no Reports tile).
const BOOKINGS_TILES = [['calendar', 'Staff calendars', 'A column for each person or table, with double-booking warnings', 'available'],
  ['trades', 'Job management', 'Visits, checklists, before and after photos, and the customer signs on screen', 'available'],
  ['devices', 'Online bookings', 'A booking form on your website, or your own riyeser.com booking page', 'beta'],
  ['clock', 'Reminder emails', 'The day before, through your own email settings', 'available'],
  ['check', 'Invoice in one click', 'Finished jobs become invoices in Riyeser Accounting or Invoices', 'available']];
for (const [, t, , st] of BOOKINGS_TILES) if (!FEATURES.some((f) => f[0] === 'bookings' && f[2] === st)) throw new Error(`BOOKINGS_TILES: ${t}`);
/** The band under the hero: the price card (or the two Accounting plans) and what's included. */
const progBand = (p, up) => {
  if (p.id.startsWith('accounting')) { const other = p.id === 'accounting' ? 'accounting-basics' : 'accounting';
    return `<section class="c blk pband" id="editions">${shead('Choose the right Accounting plan', 'Two editions of the same books. Pick the one that fits today, and switch any time. Both are free for 90 days, no card.', 'Pricing')}${editionsBlock(up)}
  <div class="pb-more">${inclDetails(p.id, p.name).replace("What's included", `Everything in ${esc(p.name.replace('Riyeser ', ''))}`)}${inclDetails(other, prog(other).name).replace("What's included", `Everything in ${esc(prog(other).short)}`)}</div>
  ${p.note ? `<p class="pnote">${esc(p.note)}</p>` : ''}
  <h3 class="cmp-h">Feature by feature</h3>${ACC_CMP(up)}</section>`; }
  const head = p.id === 'bookings' ? shead('Key features for your business', 'Free for 90 days, no card. Then one price per business.', 'Riyeser Bookings')
    : p.comesWith ? shead(`Comes with ${withName(p)}`, `${p.name} has no separate price.`, 'Pricing')
    : p.free ? shead('Free, for good', 'No time limit, no card and no user charges.', 'Pricing')
    : shead(`${p.short} pricing`, `Free for 90 days${p.firstUse ? ' from the first time you use it' : ''}, no card. Then one price per business.`, 'Pricing');
  const tiles = p.id === 'bookings' ? `<ul class="kf">${BOOKINGS_TILES.map(([ic, t, d, st]) => `<li><span class="kf-ic">${li(ic, '')}</span><b>${esc(t)}${st === 'beta' ? ' <span class="st st-beta">Beta</span>' : ''}</b><small>${esc(d)}</small></li>`).join('')}</ul>` : '';
  return `<section class="c blk pband" id="included">${head}${tiles}
  <div class="pb-grid">${heroPrice(p, up)}<div class="inclcard"><div class="ih"><b>What you get</b></div>${inclList(p.id)}</div></div>
  ${p.note ? `<p class="pnote">${esc(p.note)}</p>` : ''}
</section>`; };
/** A program card: icon, name, one line, then the price and "Learn more" pinned to the bottom (every card the same height). */
const progCard = (p, up) => `<a class="card pcard2" href="${up}programs/${p.id}.html">${iconBox(p, up)}<h3>${esc(p.short === 'Central' ? 'Riyeser Central' : p.short)}</h3><p>${esc(p.card || p.one)}</p>
<div class="cfoot"><span class="cp">${p.comesWith ? `<b class="with">${esc(withShort(p))}</b>` : p.free ? '<b class="free">Free</b>' : `<b>${usd(PRICE[MOD[p.id]])}</b>/mo for all ${esc(planName(MOD[p.id]))}`}</span><span class="more">Learn more ${ARR}</span>
<small class="cq">${p.comesWith ? 'No separate price' : p.free ? 'No time limit, no card' : esc(inclOf(MOD[p.id])[0])}</small></div></a>`;
/** The last tile in each group, so the 3-column grid has no gaps: a quiet summary with a link to the prices. */
const groupTile = (free, up) => free
  ? `<a class="card ptile" href="${up}pricing.html"><b>Free, for good</b><p>No time limit, no card and no user charges.</p><span class="more">See every price ${ARR}</span></a>`
  : `<a class="card ptile" href="${up}pricing.html#calc"><b>Free for 90 days, no card</b><p>Then Pro Tools ${usd(COLLECTION_PRICE.pro)} or Business Suite ${usd(COLLECTION_PRICE.business)} a month per business, with ${PRICE.users_included} users included. Pay yearly and get 2 months free.</p><span class="more">Work out your price ${ARR}</span></a>`;
/** Free programs, then paid ones, each in a 3-column grid (2 on tablets, 1 on phones). */
const progGrid = (list, up, head = (t) => `<h3 class="ghead">${esc(t)}</h3>`) => grouped(list, (l) => { const tools = l[0].free ? WEB_TOOLS : [];
  return `<div class="grid pgrid">${l.map((p) => progCard(p, up)).join('')}${tools.map((t) => toolCard(t, up)).join('')}${(l.length + tools.length) % 3 ? groupTile(l[0].free, up) : ''}</div>`; }, head);

const more = (t) => `<span class="more">${t} ${ARR}</span>`;
const badgeOf = (p) => p.comesWith ? `<span class="badge with">${esc(withShort(p))}</span>` : p.free ? '<span class="badge free">Free forever</span>' : '<span class="badge">Free trial</span>';

/** assets/x.webp -> assets/x.webp?v=<content hash>, so browsers fetch new pictures and styles as soon as they change. */
// Pages are collected here and written in the finalize pass at the bottom (minify, then CSP).
const PAGES = [];
const versionOf = {};
function withVersions(html) {
  return html.replace(/(assets\/[\w./-]+\.(?:webp|png|css))(?=["'\s)])/g, (m, a) => {
    if (!(a in versionOf)) { try { versionOf[a] = createHash('sha1').update(readFileSync(join(ROOT, a))).digest('hex').slice(0, 8); } catch { versionOf[a] = ''; } }
    return versionOf[a] ? `${a}?v=${versionOf[a]}` : a;
  });
}

/** Website traffic (track_visit in team/team-chat.sql; HQ → Reports → Website traffic) and, Phase 4, button presses (track_event: download, start free, buy, contact; HQ → Growth → Website funnel): one note per page view to Riyeser's
    own database, on riyeser.com only. No cookies and nothing that outlives the browser tab (a random id in sessionStorage
    counts visits); no IP address or full browser details are kept. Nothing is sent with Do Not Track or Global Privacy
    Control on, or for robots, and a failed call never affects the page. */
const TRAFFIC = (() => { const c = readFileSync(join(ROOT, 'team', 'config.js'), 'utf8'); const v = (k) => (new RegExp(k + ':\\s*"([^"]+)"').exec(c) || [])[1];
  const url = v('supabaseUrl'); const key = v('supabaseKey'); if (!url || !key) return '';
  return String.raw`<script>(function(){try{var n=navigator,L=location,h=L.hostname,u=n.userAgent;if(!/(^|\.)riyeser\.com$/.test(h)||(n.doNotTrack||self.doNotTrack)=='1'||n.globalPrivacyControl||n.webdriver||/bot|crawl|spider|slurp|headless|lighthouse|preview|facebook/i.test(u))return;
var s,S,R=function(){return Math.random().toString(36).slice(2,12)};try{S=sessionStorage;s=S.getItem('rv');if(!s){s=R()+R();S.setItem('rv',s)}}catch(e){s=R()+R()}
var q=new URLSearchParams(L.search),G=function(k){return q.get('utm_'+k)},r='',w=screen.width,z='',Z={Fiji:'Fiji',Auckland:'New Zealand',Apia:'Samoa',Tongatapu:'Tonga',Efate:'Vanuatu',Guadalcanal:'Solomon Islands',Port_Moresby:'Papua New Guinea'};
try{r=new URL(document.referrer).hostname}catch(e){}try{z=Intl.DateTimeFormat().resolvedOptions().timeZone||''}catch(e){}var a=z.split('/');
fetch('${url}/rest/v1/rpc/track_visit',{method:'POST',keepalive:true,headers:{apikey:'${key}','Content-Type':'application/json'},body:JSON.stringify({s:s,p:L.pathname,r:r==h?'':r,us:G('source'),um:G('medium'),uc:G('campaign'),d:w<640?'phone':w<1025?'tablet':'desktop',
b:/Edg\//.test(u)?'Edge':/SamsungBrowser/.test(u)?'Samsung':/Firefox|FxiOS/.test(u)?'Firefox':/Chrome|CriOS/.test(u)?'Chrome':/Safari/.test(u)?'Safari':'Other',l:n.language,
g:a[0]=='Australia'?a[0]:a[0]=='Pacific'?Z[a[1]]||'Pacific':/^(Asia|Europe|Africa)$/.test(a[0])?a[0]:a[0]=='America'?'Americas':'Other'})}).catch(function(){});
var E=function(k,pr){fetch('${url}/rest/v1/rpc/track_event',{method:'POST',keepalive:true,headers:{apikey:'${key}','Content-Type':'application/json'},body:JSON.stringify({s:s,k:k,pr:pr||null,p:L.pathname})}).catch(function(){})};
document.addEventListener('click',function(ev){try{var t=ev.target.closest&&ev.target.closest('a[href]');if(!t)return;var x=new URL(t.href,L.href),m,ad=x.searchParams.get('add');
if(m=/\/download\/([a-z0-9-]+)\.html$/.exec(x.pathname)||/\/functions\/v1\/download\/([a-z0-9-]+)/.exec(x.pathname))E('download_click',m[1]);
else if(/\/link\/$/.test(x.pathname)&&x.searchParams.has('buy'))E('buy_click',(ad||'').split(',')[0]);
else if(/\/link\/$/.test(x.pathname)&&x.searchParams.has('signup'))E('trial_click',(ad||'').split(',')[0]);
else if(/\/link\/$/.test(x.pathname)&&x.searchParams.has('contact')||x.protocol=='mailto:')E('contact_click')}catch(e){}},true)}catch(e){}})()</script>`; })();

// Search engine ownership: Google Search Console / Bing Webmaster Tools give a code for a <meta> tag. Put it in these
// (or set GOOGLE_SITE_VERIFICATION / BING_SITE_VERIFICATION when building) and it goes on the home page only.
const VERIFY = { google: process.env.GOOGLE_SITE_VERIFICATION || '', bing: process.env.BING_SITE_VERIFICATION || '' };
// The redesigned header: which top menu is highlighted, and what's under Resources.
const RD_ACTIVE = { programs: 'business', help: 'resources', downloads: 'resources', developers: 'resources' };
const RESOURCES = [['help.html', 'Help Centre', 'Step-by-step guides for every program'], ['guides/', 'Guides', 'Plain-English answers for small businesses'], ['help/start.html', 'Getting started', 'Install Central and add programs'],
  ['downloads.html', 'Downloads', 'Installers for Windows 10 and 11'], ['features.html', 'What works today', 'Every feature and its status'],
  ['hardware.html', 'Hardware', 'Printers, scanners, tills and phones'], ['countries.html', 'Countries', 'Tax and currency setup by country'],
  ['releases.html', 'Release notes', "What's new in each version"], ['developers/', 'Developers', 'API, webhooks and the booking widget'],
  ['trust.html', 'Trust & security', 'Where your data lives'], ['/link/?contact', 'Contact support', 'A real person will reply']];
function page({ path, title, description, active, body, noindex = false, jsonld = [], ogImage = 'assets/central-home.webp', icon = null }) {
  const depth = path.split('/').length - 1;
  const up = depth ? '../'.repeat(depth) : '';
  const url = `${SITE}/${path === 'index.html' ? '' : path}`;
  const ld = [...(path === 'index.html' ? [ORG, { '@type': 'WebSite', name: 'Riyeser', url: 'https://riyeser.com/', publisher: { '@id': 'https://riyeser.com/#org' } }] : []), ...jsonld];
    const html = `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8"><meta name="color-scheme" content="light">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(metaDesc(description))}">${noindex ? '<meta name="robots" content="noindex">' : ''}
<meta property="og:type" content="website"><meta property="og:site_name" content="Riyeser"><meta property="og:locale" content="en_AU">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(metaDesc(description))}">
<meta property="og:image" content="${SITE}/${ogImage}"><meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(metaDesc(description))}"><meta name="twitter:image" content="${SITE}/${ogImage}">
<link rel="canonical" href="${url}">
${iconLinks(up, icon)}${path === 'index.html' && VERIFY.google ? `\n<meta name="google-site-verification" content="${esc(VERIFY.google)}">` : ''}${path === 'index.html' && VERIFY.bing ? `\n<meta name="msvalidate.01" content="${esc(VERIFY.bing)}">` : ''}${ld.length && !noindex ? `\n<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': ld }).replace(/</g, '\\u003c')}</script>` : ''}
<link rel="stylesheet" href="${up}assets/tokens.css"><link rel="stylesheet" href="${up}assets/site.css">
${path === 'index.html' && SERVICES_MOVED && ASBUILT ? `<script>/* As Built now lives at ${SERVICES_APP}/ - forward its old links: demo and sign-in links,
   project and QR links (#/p/...), sign-in emails (#access_token, ?code=) and the installed app (start screen icon). */
(function(){var s=location.search,h=location.hash,app=false;try{app=matchMedia('(display-mode: standalone)').matches}catch(e){}
if(/[?&](demo|signin|code|error|token_hash|type)\\b/.test(s)||/^#(\\/|access_token|error|type=|refresh_token)/.test(h)||/[&#](access_token|type=recovery)/.test(h)||app)
location.replace(${JSON.stringify(SERVICES_APP)}+'/'+s+h)})()</script>` : ''}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${header(up, RD_ACTIVE[active] || active, { industries: INDUSTRIES, resources: RESOURCES })}
<main id="main" tabindex="-1">${body(up)}</main>
${footer(up, { industries: INDUSTRIES })}
<script>/* links inside cards and menus (data-href) */
document.addEventListener('click',function(e){var x=e.target.closest&&e.target.closest('[data-href]');if(!x)return;e.preventDefault();e.stopPropagation();location.href=x.getAttribute('data-href')},true);
document.addEventListener('keydown',function(e){var x=e.target.closest&&e.target.closest('[data-href]');if(x&&(e.key==='Enter'||e.key===' ')){e.preventDefault();location.href=x.getAttribute('data-href')}});</script>
<script>/* the Help Centre search button: open the first result, or go to the box */
document.querySelectorAll('[data-gosearch]').forEach(function(b){b.addEventListener('click',function(){var a=document.querySelector('#hres a');if(a)location.href=a.href;else document.getElementById('hq').focus()})});</script>
<script>${RD_JS}</script>
${TRAFFIC}
</body>
</html>
`;
  const file = join(OUT, path);
  mkdirSync(dirname(file), { recursive: true });
  // Written at the end (finalize, bottom of this file): the page is minified first, then the CSP is built from the
  // minified inline scripts, so the script hashes still match. Deferring keeps page() synchronous for every caller.
  PAGES.push([file, withVersions(html)]);
}

// A Content-Security-Policy for every page: our own files, the inline scripts on that page (by their SHA-256), and
// GitHub's API (the download buttons find the newest installer). Nothing else may load or run. (frame-ancestors and
// the other headers can't be set from a <meta>: they belong in Cloudflare, see F16.)
// Website traffic (track_visit) goes to Riyeser's own Supabase project: its address comes from team/config.js.
const SUPABASE_ORIGIN = (() => { try { const m = /supabaseUrl:\s*"([^"]+)"/.exec(readFileSync(join(ROOT, 'team', 'config.js'), 'utf8')); return m ? new URL(m[1]).origin : ''; } catch { return ''; } })();
function withCsp(html) {
  const hashes = [...new Set([...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map((m) => `'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`))];
  const csp = ["default-src 'self'", `script-src 'self' https://static.cloudflareinsights.com ${hashes.join(' ')}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self' data:",
    `connect-src 'self' https://api.github.com https://cloudflareinsights.com${SUPABASE_ORIGIN ? ' ' + SUPABASE_ORIGIN : ''}`, "frame-src 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"].join('; ');
  return html.replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">`);
}

const freeLine = 'Free download · no sign-up · no card · works offline';

// Riyeser Accounting comes in two editions: one download, the licence decides which one you get.
const EDITIONS = [
  { name: 'Accounting Basics', m: 'basic', app: 'accounting-basics',
    blurb: 'Everything a small shop or sole trader needs to invoice and keep stock.',
    has: ['Quotes, invoices and receiving payments', 'Customers, suppliers, bills and staff expense claims', 'Stock, stocktake and purchase orders for low stock',
      'Simple money in and money out', 'Works with Riyeser POS, the till app', 'Profit & Loss, GST summary, who owes you, sales and stock reports'] },
  { name: 'Accounting Plus', m: 'plus', app: 'accounting',
    blurb: 'Everything in Basics, plus the tools for full books.',
    has: ['Everything in Accounting Basics', 'Bank reconciliation and bank statement import',
      'General journal and search transactions', 'Jobs and budgets', 'Balance Sheet, Trial Balance and every report', 'Payroll in your books (an Australian estimate only: not for real pay runs yet)'] },
];
/** The Accounting Basics / Plus comparison: two equal cards, each price on its own line, and a short note. */
const editionsBlock = (up) => `
<div class="plans eds">${EDITIONS.map((e, i) => `<div class="plan${i ? ' best' : ''}"><div class="k">${appImg(e.app, up)}<b>${esc(e.name)}</b><span class="badge${i ? '' : ' free'}">90-day free trial</span></div>
  <div class="price">${usd(PRICE[e.m])}<small>/month</small></div><div class="psub">for all ${esc(planName(e.m))} programs, per business · ${PRICE.users_included} users incl. · +${usd(PRICE.extra_user)} per extra user</div><p>${esc(e.blurb)}</p>
  <ul class="edlist">${e.has.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>${buyBtns(e.m)}</div>`).join('')}</div>
<p class="ednote">Accounting Basics comes with Pro Tools and Accounting Plus with Business Suite. Plus includes everything in Basics, so a business with Business Suite doesn't need Basics as well. Switch either way any time; your books carry over, and Plus-only records wait safely in Basics.</p>`;
const ctaBlock = (up, title = 'Try Riyeser free', text = 'Download, install in one click, and keep everything on your own computer.') => `
<section class="c" style="padding-bottom:0"><div class="cta"><h2>${title}</h2><p>${text}</p>
<div class="ctas"><a class="btn t big" href="${up}downloads.html">${WINDL}</a><a class="btn glass big" href="${up}help.html">Help Centre</a></div>
<p class="fine">Windows 10 &amp; 11 · Free tools forever · paid programs free to start · no card</p></div></section>`;

// ---------- home ----------
page({
  path: 'index.html', title: 'Riyeser – Free Tools, Pro Tools and Business Software', active: '',
  description: 'Riyeser: free online tools, professional applications and business software for accounting, payroll, point of sale, bookings and team communications.',
  body: (up) => homeBody(up),
});

// ---------- all products (the catalogue), collections and products in development ----------
page({ path: 'products.html', title: 'All Products: Business Software & Free Tools — Riyeser', active: '', jsonld: [crumbs([['Home', ''], ['Products', 'products.html']])], description: `Every Riyeser product in one place: ${PRODUCTS.length} free tools, Pro Tools and Business Suite programs, with search and filters.`, body: (up) => productsBody(up) });
// SEO titles for the collection pages: the words people search for, 30-60 characters.
const COLLECTION_TITLE = { pro: 'Pro Tools: Invoicing, PDF & Estimating Software — Riyeser', business: 'Business Suite: Accounting, Payroll & POS Software — Riyeser' };
for (const c of COLLECTIONS) {
  if (c.id === 'free') continue; // the Free Tools page is written into tools/ after the tools are copied (below)
  page({ path: `${c.href}index.html`, icon: c.mark, title: COLLECTION_TITLE[c.id] || `${c.name} — Riyeser`, active: c.id, description: `${c.name}: ${c.tagline} ${c.hero}`,
    jsonld: [crumbs([['Home', ''], [c.name, c.href]])], body: (up) => collectionBody(c, up) });
}
page({ path: 'tools/index.html', icon: 'col-free-tools', title: 'Free Online Business Tools — Riyeser', active: 'free', description: `Free Tools from Riyeser: ${COLLECTIONS[0].tagline} QR codes, a PDF viewer, file conversion, business calculators, notes, tasks, scanning, templates and image editing in your browser.`,
  jsonld: [crumbs([['Home', ''], ['Free Tools', 'tools/']])], body: (up) => collectionBody(COLLECTIONS[0], up) });
// SEO titles for the Pro Tools pages: the words people search for, under 60 characters so Google shows them whole.
// (The page's own heading still uses PRO_INFO[id].h.)
const PRO_SEO_TITLE = {
  assets: 'Assets: Asset Register & Maintenance Software', automate: 'Automate: Office Workflow Automation Software',
  compliance: 'Compliance: Licence & Certificate Tracking', desk: 'Desk: Shared Inbox & Help Desk Software',
  draw: 'Draw: Plan Markup Software for Installers', fleet: 'Fleet: Fleet Management Software for Windows',
  inspect: 'Inspect: Inspection & Safety Checklist Software', reports: 'Reports: Photographic Report Software',
  sign: 'Sign: Electronic Signature Software', vault: 'Vault: Business File Storage with Versions',
};
for (const p of PRODUCTS.filter((x) => x.status === 'dev' || x.pt)) {
  const pro = PRO_INFO[p.id];
  page({ path: `products/${p.id}.html`, icon: p.logo, title: pro ? `${PRO_SEO_TITLE[p.id] || `${p.name}: ${pro.h.replace(/\.$/, '')}`} — Riyeser` : `${p.name} (in development) — Riyeser`, active: p.collection,
    description: pro ? `${p.name} for Windows: ${pro.lead} Part of Pro Tools: ${usd(COLLECTION_PRICE.pro)} a month (founding price) for all Pro Tools programs together, ${PRICE.users_included} users included. Download it free for 90 days, no card.` : `${p.name}: ${p.summary} In development: not available yet.`,
    jsonld: [crumbs([['Home', ''], ['Products', 'products.html'], [p.name, `products/${p.id}.html`]])], body: (up) => (pro ? proToolBody(p, pro, up) : devBody(p, up)) });
}

// programs.html (all programs) is now products.html: the old address forwards there (redirects, below).

// ---------- industries ----------
// Titles say what people search for ('business software for retail'), not just the industry's name.
for (const ind of INDUSTRIES) {
  page({
    path: `industries/${ind.id}.html`, title: `Business Software for ${ind.title} — Riyeser`, active: 'industries', jsonld: [crumbs([['Home', ''], [ind.name, `industries/${ind.id}.html`]])],
    description: `${ind.title}: ${ind.lead}`,
    body: (up) => `${bandHero({ eyebrow: 'Industries', title: esc(ind.title), lead: esc(ind.lead) })}
<div class="c">
  <div class="itabs">${INDUSTRIES.map((o) => `<a href="${indLink(o, up)}"${o.id === ind.id ? ' class="on" aria-current="page"' : ''}>${li(o.icon, '')}${esc(o.title)}</a>`).join('')}</div>
  <div class="ind-split">
    <div class="t"><h2>${esc(ind.h)}</h2><p>${esc(ind.p)}</p>
      <a class="btn p" href="${up}programs/${ind.cta[0]}.html">${esc(ind.cta[1])} ${ARR}</a>
      ${ind.photo ? `<div class="photo-card"><img src="${up}assets/photos/${ind.photoTall || ind.photo}" alt="" width="500" height="300" style="width:100%;max-height:300px;object-fit:cover${ind.photoPos ? `;object-position:${ind.photoPos}` : ''}"></div>` : ''}</div>
    ${winFrame(up, ind.shotApp, ind.shotName, ind.shot, `${ind.shotName} screenshot`, ind.shotW, ind.shotH)}
  </div>
</div>
<section class="c"><h2 class="h2">The programs that help</h2><p class="sub">What each one does for ${esc(ind.name.toLowerCase())}.</p>
  <div class="progrow">${[...ind.progs].sort((x, y) => PROGRAMS.findIndex((p) => p.id === x[0]) - PROGRAMS.findIndex((p) => p.id === y[0])).map(([id, pts]) => { const p = prog(id); return `<a class="card" href="${up}programs/${id}.html">${badgeOf(p)}${iconBox(p, up)}<h3>${esc(p.short === 'Central' ? 'Riyeser Central' : p.short)}</h3><ul class="ticks">${pts.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>${more('Learn more')}</a>`; }).join('')}</div>
</section>
${ctaBlock(up, `Try Riyeser for ${esc(ind.name.toLowerCase())}`, 'Download Riyeser Central, add the programs above, and keep everything on your own computer.')}`,
  });
}

// ---------- all industries (the home page's "Explore all industries" and the Industries menu) ----------
page({
  path: 'industries.html', title: 'Business Software by Industry — Riyeser', active: 'industries', jsonld: [crumbs([['Home', ''], ['Industries', 'industries.html']])],
  description: 'Riyeser for trades and construction, restaurants and hospitality, retail and shops, sole traders, appointment businesses, professional services and accounting practices.',
  body: (up) => `${bandHero({ eyebrow: 'Industries', title: 'Solutions for every business', lead: 'Pick what sounds like you. Install only the programs you need; they all share one home screen.' })}
<section class="c blk first" aria-labelledby="all-ind"><h2 class="sr-only" id="all-ind">All industries</h2><div class="sols all">${INDUSTRIES.map((i) => solCard(i, up)).join('')}</div></section>
${ctaBlock(up, 'Start with the free tools', 'Download Riyeser Central, add the programs you need, and keep everything on your own computer.')}`,
});

// ---------- guides (content/guides.mjs): plain-English answers to what small businesses search for ----------
// Each guide answers its question in the first paragraph, says what Riyeser doesn't do, links to the programs and
// pricing, and carries FAQ structured data from its real questions and answers. Listed on /guides/ and in the sitemap.
const guideLink = (g, up) => `${up}guides/${g.id}.html`;
const guideCards = (list, up) => `<div class="tcards">${list.map((g) => `<a class="tcard" href="${guideLink(g, up)}"><b class="tc-h">${esc(g.h1)}</b><p>${esc(g.description)}</p>${more('Read the guide')}</a>`).join('')}</div>`;
for (const g of GUIDES) {
  const others = GUIDES.filter((o) => o !== g);
  page({
    path: `guides/${g.id}.html`, title: g.title, active: 'resources', description: g.description,
    ogImage: g.shot ? `assets/${g.shot[2]}` : undefined,
    jsonld: [crumbs([['Home', ''], ['Guides', 'guides/'], [g.h1, `guides/${g.id}.html`]]),
      { '@type': 'Article', headline: g.title, description: g.description, dateModified: g.updated, inLanguage: 'en', mainEntityOfPage: `${SITE}/guides/${g.id}.html`,
        author: { '@type': 'Organization', name: 'Riyeser', url: 'https://riyeser.com/' }, publisher: { '@id': 'https://riyeser.com/#org' } },
      ...(g.faq?.length ? [{ '@type': 'FAQPage', mainEntity: g.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }] : [])],
    body: (up) => `${bandHero({ eyebrow: esc(g.eyebrow || 'Guide'), title: esc(g.h1), lead: esc(g.lead) })}
<article class="c guide">
${g.shot ? winFrame(up, g.shot[0], g.shot[1], g.shot[2], g.shot[3], g.shot[4], g.shot[5]) : ''}
${g.body(up)}
${g.faq?.length ? `<h2 id="faq">Questions and answers</h2><div class="faq">${g.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>` : ''}
<p class="note">Programs in this guide: ${g.progs.map((id) => prog(id)).filter(Boolean).map((p) => `<a class="more" href="${up}programs/${p.id}.html">${esc(p.name)}</a>`).join(' · ')} · <a class="more" href="${up}pricing.html">Pricing</a> · <a class="more" href="${up}features.html">What works today</a>. Checked against the site on ${esc(g.updated)}.</p>
${others.length ? `<h2>More guides</h2>${guideCards(others, up)}` : ''}
</article>
<section class="c" style="padding-bottom:0"><div class="cta"><h2>Try it free for 90 days</h2><p>Create your free Riyeser account, or download Riyeser Central and add the programs you need. No card.</p>
<div class="ctas"><a class="btn t big" href="/link/?signup">Start your free trial</a><a class="btn glass big" href="${up}downloads.html">${WINDL}</a></div>
<p class="fine">Windows 10 &amp; 11 · Free tools forever · paid programs free for 90 days · no card</p></div></section>`,
  });
}
page({
  path: 'guides/index.html', title: 'Guides for Small Business Software — Riyeser', active: 'resources',
  description: 'Plain-English guides for small businesses in Australia, New Zealand, Fiji and the Pacific: payroll, point of sale, quoting, jobs and the books.',
  jsonld: [crumbs([['Home', ''], ['Guides', 'guides/']]), { '@type': 'CollectionPage', name: 'Riyeser guides', url: `${SITE}/guides/`, hasPart: GUIDES.map((g) => ({ '@type': 'Article', headline: g.title, url: `${SITE}/guides/${g.id}.html` })) }],
  body: (up) => `${bandHero({ eyebrow: 'Guides', title: 'Guides for small businesses', lead: 'Straight answers to the questions owners ask before choosing software: what it does, what it costs, and what it doesn\'t do yet.' })}
<section class="c blk first guide">
<p>These guides are written for small businesses in Australia, New Zealand, Fiji and the Pacific: trades and construction, shops,
restaurants and cafes, hotels and resorts, appointment businesses and sole traders. Each one starts with the answer, says plainly where
Riyeser fits and where it doesn't, and links to the program pages and <a href="${up}pricing.html">pricing</a> so you can check the details
yourself. Riyeser's programs run on Windows 10 and 11 PCs and keep your records on your own computer.</p>
${guideCards(GUIDES, up)}
<p>Looking for step-by-step help with a program you already use? The <a href="${up}help.html">Help Centre</a> has a guide for every
program, using the same button names you see on screen. To see every feature and whether it is available today, in beta or coming soon,
open <a href="${up}features.html">What works today</a>. Every paid program is free for 90 days, with no card, and Riyeser Central and the
Free Tools are free forever.</p>
</section>
${ctaBlock(up, 'Try Riyeser free', 'Download Riyeser Central, add the programs you need, and keep everything on your own computer.')}`,
});

// ---------- As Built sign in (hands over to the real sign-in in the Services app) ----------
// ---------- program pages ----------
for (const p of PROGRAMS.filter((x) => !x.custom)) {
  const m = MOD[p.id];
  const rel = (RELATED[p.id] || []).map(([id, why]) => [prog(id), why]).filter(([o]) => o && PROGRAMS.includes(o));
  page({
    path: `programs/${p.id}.html`, title: SEO_TITLE[p.id] || `${p.name} — ${p.pitch}`, active: 'programs', icon: p.logo || p.id,
    description: `${p.name}: ${p.one}`,
    ogImage: SHOTS[p.id] ? `assets/shots/${SHOTS[p.id][0][0]}.webp` : p.shot ? `assets/${p.shot}` : undefined,
    jsonld: [ORG, appLd(p), crumbs([['Home', ''], ['Programs', 'programs.html'], [p.name, `programs/${p.id}.html`]])],
    body: (up) => `
${progHero(p, up)}
${progBand(p, up)}
${FACTS[p.id] ? `<section class="c blk" id="glance">${shead('At a glance', 'Where it runs, what it needs and what it doesn\'t do yet.', 'Good to know')}
  <div class="glance-grid">${glance(p, up)}<div class="glance-side"><h3>Not yet, and new</h3>${notYet(p.id) || '<p class="muted">Nothing to flag: everything listed above is in the current release.</p>'}<p class="muted small">See every feature and its status on <a class="more" href="${up}features.html#${p.id}">What works today</a>.</p></div></div>
</section>` : ''}
${gallery(p.id, up)}
${rel.length ? `<section class="c blk">${shead('Works with', 'Every Riyeser program shows up in Riyeser Central, your home screen for the whole business.')}
  <div class="wrow">${rel.map(([o, why]) => `<a href="${up}programs/${o.id}.html">${appImg(o.id, up)}<span><b>${esc(o.short === 'Central' ? 'Riyeser Central' : o.short)}</b><small>${esc(why)}</small></span>${ARR}</a>`).join('')}</div>
</section>` : ''}
${PROG_FAQ[p.id] ? `<section class="c blk" id="faq">${shead('Questions', '', 'FAQ')}<div style="max-width:920px">${progFaq(p.id)}
  <p class="note" style="margin-top:18px">More help: the <a class="more" href="${up}help/${p.id}.html">${esc(p.short === 'Central' ? 'Riyeser Central' : p.short)} guide</a> · <a class="more" href="/link/?contact">Contact support</a> · <a class="more" href="mailto:${EMAIL}">${EMAIL}</a></p></div></section>` : ''}
${GUIDES.some((g) => g.progs[0] === p.id) ? `<section class="c blk">${shead('Guides', 'Plain-English answers before you choose.')}${guideCards(GUIDES.filter((g) => g.progs[0] === p.id), up)}</section>` : ''}
${ctaBlock(up, p.file ? `Get ${p.name}` : 'Start with Riyeser Central')}
${videoOf(p.id) ? videoBox() : ''}`,
  });
}

// ---------- As Built (content carried over from the original riyeser.com homepage and FAQ) ----------
if (ASBUILT) {
  const p = prog('services');
  const TRADES = [['Data and comms', 'Fibre, copper, racks and every port'], ['Electrical', 'Boards, circuits, outlets and test results'], ['Fire', 'Detection, sprinklers, hydrants and panels'],
    ['Water', 'Mains, valves, meters and fixtures'], ['Drainage', 'Sewer, stormwater, pits and falls'], ['Mechanical', 'Ducts, refrigerant, plant and controls'], ['Security', 'Cameras, readers, locks and alarms'],
    ['Audio visual', 'Speakers, displays and control'], ['Gas', 'Mains, meters and shut-offs'], ['Risers and trenches', 'How services move between levels']];
  const STEPS = [['Put your drawings in', 'Upload PDF or image plans for each level, then set the scale with two taps.'], ['Mark up as it goes in', 'Add outlets, boards, pits and racks. Draw each cable or pipe, connect its ends and pick the port it lands on.'],
    ['Check, test and photograph', 'Run the checklist on each item, record test results and add photos before the wall or trench closes.'], ['Hand it over', 'Print the handover pack, as-builts, schematics and port schedules. Everything is already in them.']];
  const HANDOVER = [['services-schematic.webp', 'Schematics for any service', 'See what connects to what, port by port, for one item, one area or the whole site.', 'A schematic with outlets linked to a comms cabinet'],
    ['services-trace.webp', 'Follow any run, end to end', 'Pick a port, outlet or valve and the route lights up on the plan.', 'A water main route highlighted on a floor plan'],
    ['services-report.webp', 'Test reports for every trade', 'Checklists, readings, defects and photos in one clean report.', 'Two pages of a power test report'],
    ['services-asbuilt.webp', 'As-builts as you go', 'Mark up what went in as it goes in, and the as-built is ready when the job is.', 'An as-built drawing with a title block']];
  const FAQ = [
    ['About As Built', [
      ['What is it?', 'An app for marking up building services on your drawings while they\'re installed. You record every cable, pipe and duct, connect each one from end to end, run inspections, add photos and test results, and print the handover pack, as-builts, schematics and port schedules at the end.'],
      ['Who is it for?', 'Electrical, data and comms, fire, plumbing, drainage, mechanical, security and AV contractors, plus the project managers, supervisors and clients who need to see what\'s been installed and checked.'],
      ['Can I try it first?', 'Yes. Open the demo to explore a marked-up resort with a guided tour. Nothing is saved, and it resets each time you visit.']]],
    ['Using it on site', [
      ['Which devices does it work on?', 'Phones, tablets and computers, in any modern browser. On a phone or tablet you can add it to your home screen so it opens like an app.'],
      ['Does it work without signal?', 'Yes. Everything you record is saved on your device straight away, and it syncs with your team when you\'re back in range. The status at the top shows when everything is saved.'],
      ['What drawings can I use?', 'PDF files and images such as PNG or JPG. Each page becomes a level you can mark up. Set the scale once and lengths are measured for you.'],
      ['Do the symbols follow Australian Standards?', 'The plan symbols are based on AS/NZS 1102.11 conventions for electrical and communications items and AS 1670 for fire. You can also switch on AS 5488 service colours in Settings. Tap Key on the plan to see what each symbol means.'],
      ['Can I connect an outlet to a specific patch panel port?', 'Yes. Open the outlet, choose how many ports it has, then pick the rack, panel and port number for each one. The cable, terminations and test results are recorded end to end, and they show up in the schematic and port schedule.']]],
    ['Sharing and handover', [
      ['What can I print or export?', 'A full handover pack, as-built drawings, schematics for any service, item or area, port and circuit schedules, labels, RFIs, defect reports and test reports. Each prints straight to PDF.'],
      ['Can a client answer an RFI without an account?', 'Yes. Send them a client link for that RFI or defect. They can see it and reply, but nothing else in your project.'],
      ['Who can see my projects?', 'Only people your admin adds to your team, at the access level they\'re given.']]],
    ['Your information and accounts', [
      ['Who owns my project information?', 'You do, or your client does, as you\'ve agreed between you. We only store and process it to run As Built for you. See the terms of use.'],
      ['How do I get it for my team?', `Email ${EMAIL} with your company name and roughly how many people will use it, and we'll set you up.`],
      ['I\'ve forgotten my password', `Ask your admin to reset it, or email ${EMAIL}.`],
      ['How do I get help?', `Tap the ? button in the app for help on the screen you're on, read the help guide, or email ${EMAIL}.`]]],
  ];
  page({
    path: 'programs/services.html', title: 'As Built — map every service while the building goes up', active: 'programs',
    description: 'Cables, pipes and ducts marked on your drawings as they go in, linked end to end, with inspections, test results and photos. As-builts done at handover.',
    body: (up) => `
<div class="hero"><div class="c"><div>
  <div class="phead-who" style="display:flex;align-items:center;gap:18px;margin-bottom:18px">${iconBox(p, up)}<span class="eyebrow" style="margin:0">As Built</span></div>
  <h1>Map every service while the building goes up</h1>
  <p class="lead">Cables, pipes and ducts marked on your drawings as they go in, linked end to end, with the inspections, test results and photos on each item. At handover, the as-builts are already done.</p>
  <div class="ctas" style="justify-content:flex-start"><a class="btn p big" href="${SERVICES_APP}/?demo">${PLAY} Try it now, free</a>${SERVICES_WIN ? `<a class="btn s big" href="${up}download/services.html">${DL} Windows app</a>` : ''}<a class="btn s big" href="${SERVICES_APP}/">Sign in</a></div>
  ${SERVICES_WIN ? '<p class="fine">Works in any web browser, on phones and tablets — or install the Windows app: it works on your PC with no account and no internet, and can sync to your online account.</p>' : ''}
  <p class="fine">No sign-up for the demo. Explore a marked-up resort with a guided tour.</p>
</div>${winFrame(up, 'services', 'As Built', 'services-trace.webp', 'A water main route highlighted on a floor plan', 1500, 783)}</div></div>
<section class="c"><h2 class="h2">How it works</h2><p class="sub">From the first drawing to the handover pack.</p>
  <div class="fgrid steps4">${STEPS.map(([h, t], i) => `<div class="f"><div class="k">Step ${i + 1}</div><h4 style="margin-top:6px">${esc(h)}</h4><p>${esc(t)}</p></div>`).join('')}</div></section>
<section class="c"><h2 class="h2">One drawing for every trade</h2><p class="sub">Each trade gets its own symbols, checklists and reports.</p>
  <div class="fgrid trades">${TRADES.map(([h, t]) => `<div class="f"><h4>${esc(h)}</h4><p>${esc(t)}</p></div>`).join('')}</div></section>
<section class="c"><h2 class="h2">What you hand over</h2><p class="sub">Everything is already in them — no rework at the end of the job.</p>
  <div class="grid two">${HANDOVER.map(([img, h, t, alt]) => `<div class="card"><img src="${up}assets/${img}" alt="${esc(alt)}" loading="lazy" style="border-radius:12px;margin-bottom:14px;border:1px solid var(--line)"><h3>${esc(h)}</h3><p>${esc(t)}</p></div>`).join('')}</div></section>
<section class="c"><div class="ind-split" style="padding:0"><div class="t"><span class="k">On site</span><h2 style="margin-top:8px">Built for the people doing the work</h2>
  <p>Big buttons, works with no signal, and syncs when you're back in range. Phones, tablets and computers — add it to your home screen and it opens like an app.</p>
  <ul class="ticks"><li>Electrical: boards, circuits and test results on record</li><li>IT and comms: racks, fibre and copper, port by port</li><li>Plumbing: pipe routes and pressure tests before the wall closes</li><li>Every trade working from the same drawing</li></ul></div>
  <img class="pshot" src="${up}assets/services-report.webp" alt="Two pages of a power test report" loading="lazy"></div></section>
<section class="c" id="faq" style="max-width:920px"><h2 class="h2">Questions and answers</h2>
  ${FAQ.map(([g, qs]) => `<h3 style="margin:28px 0 12px;font-size:19px">${esc(g)}</h3><div class="faq">${qs.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>`).join('')}
  <p class="note" style="margin-top:24px">More help: the <a class="more" href="${SERVICES_APP}/help.html">help guide</a> · <a class="more" href="${up}terms.html">Terms of use</a> · <a class="more" href="mailto:${EMAIL}">${EMAIL}</a></p></section>
<section class="c"><div class="cta"><h2>See it on a real job</h2><p>Try the demo now, or email us to set As Built up for your team.</p>
  <div class="ctas"><a class="btn t big" href="${SERVICES_APP}/?demo">${PLAY} Try the demo</a><a class="btn glass big" href="mailto:${EMAIL}?subject=${encodeURIComponent('As Built enquiry')}">${EMAIL}</a></div></div></section>`,
  });
}

// ---------- terms of use (as published on riyeser.com, 8 November 2026) ----------
page({
  path: 'terms.html', title: 'Terms of Use: Website, App and Demo — Riyeser', active: '', jsonld: [crumbs([['Home', ''], ['Terms of use', 'terms.html']])],
  description: 'Terms of use for Riyeser and As Built: your right to use Riyeser, your project information, confidentiality, the demo, liability and governing law.',
  body: () => `<div class="c legal" style="max-width:820px;padding:56px 24px 64px">${TERMS}</div>`,
});

// ---------- download hand-off pages: riyeser.com/download/<program>.html ----------
// Counts the download honestly, then starts it. The page asks the "download" function (supabase/functions/download on
// main) for the newest file: the function records one row (program, release, country, the page the button was on,
// a salted daily hash for de-duplicating; never an IP address or browser details) and answers with the GitHub link.
// If the function is slow, missing or down, the page goes straight to GitHub after 4 seconds: a download never waits on
// counting. HQ staff who ticked "Don't count downloads from this browser" (HQ → Downloads) are marked staff; anything
// off riyeser.com is marked test; automated browsers are marked bot. The plain button works without JavaScript too
// (the function counts it and sends the browser on). Our CI downloads from GitHub directly, never through here.
const DOWNLOAD_FN = SUPABASE_ORIGIN ? `${SUPABASE_ORIGIN}/functions/v1/download/` : '';
const STAFF_KEY = 'riyeser-hq-nocount';   // HQ → Downloads sets it (hq.js)
const handoff = (fn) => String.raw`<script>(function(){var b=document.getElementById('dlgo'),st=document.getElementById('dlst'),G=b.getAttribute('data-gh'),F=${JSON.stringify(fn)},h=location.hostname,done=0;
function go(x){if(done)return;done=1;b.href=x;st.textContent='Your download has started. Check your browser’s downloads.';location.href=x}
if(!F||!window.fetch){go(G);return}var q=['js=1'];
try{var r=new URL(document.referrer);if(r.hostname===h){if(!/\/download\//.test(r.pathname))q.push('from='+encodeURIComponent(r.pathname.replace(/^\/software(?=\/)/,'')))}else if(/^https?:$/.test(r.protocol))q.push('from='+encodeURIComponent(r.hostname))}catch(e){}
try{if(localStorage.getItem(${JSON.stringify(STAFF_KEY)})==='1')q.push('staff=1')}catch(e){}
try{q.push('tz='+encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone||''))}catch(e){}
if(navigator.webdriver)q.push('wd=1');if(!/(^|\.)riyeser\.com$/.test(h))q.push('test=1');
var t=setTimeout(function(){go(G)},4000);
fetch(F+'&'+q.join('&')+'&mode=json',{credentials:'omit'}).then(function(r){return r.ok?r.json():null}).then(function(j){clearTimeout(t);
go(j&&${GH_FILE_RE}.test(j.url)?j.url:G)}).catch(function(){clearTimeout(t);go(G)})})()</script>`;
for (const p of PROGRAMS.filter((x) => x.file)) {
  const gh = `${RELEASES}/${p.file}`;
  const fn = DOWNLOAD_FN ? `${DOWNLOAD_FN}${p.id}?file=${p.file}` : '';
  const nm = p.id === 'central' ? 'Riyeser Central' : p.name;
  page({
    path: `download/${p.id}.html`, title: `Downloading ${nm}`, active: 'downloads', noindex: true, icon: markOf(p.id) || p.id,
    description: `${nm} for Windows 10 and 11: your download starts by itself.`,
    body: (up) => `<section class="dlgo"><div class="c">
  <div class="dlgo-card">
    ${appImg(p.id, up, 'dlgo-ic')}
    <h1 class="dlgo-h">Your download is starting</h1>
    <p class="dlgo-sub"><b>${esc(nm)}</b> for Windows 10 &amp; 11 <span class="dlgo-file">${esc(p.file)}</span></p>
    <p class="dlgo-st" id="dlst" role="status" aria-live="polite">Getting the newest version…</p>
    <a class="btn p big" id="dlgo" href="${esc(fn || gh)}" data-gh="${esc(gh)}">${DL} Download ${esc(nm)}</a>
    <p class="dlgo-alt">Didn’t start? Press the button to download ${esc(nm)}.</p>
  </div>
  <ol class="dlgo-steps">
    <li><span class="n">1</span><div><b>Open the file</b><small>When it finishes, open ${esc(p.file)} from your browser’s downloads.</small></div></li>
    <li><span class="n">2</span><div><b>Let it install</b><small>If Windows asks, choose <i>More info</i> and <i>Run anyway</i>. It installs in about a minute.</small></div></li>
    <li><span class="n">3</span><div><b>Start using it</b><small>${p.id === 'central' ? 'Riyeser Central opens and helps you add the programs you need.' : `${esc(nm)} opens. Riyeser Central keeps it up to date.`}</small></div></li>
  </ol>
  <p class="dlgo-back"><a href="${up}programs/${p.id}.html">${esc(nm)}</a> · <a href="${up}downloads.html">All downloads</a> · <a href="${up}help/start.html">Getting started</a></p>
</div></section>
${handoff(fn)}`,
  });
}

// ---------- downloads ----------
page({
  path: 'downloads.html', title: 'Download Riyeser for Windows', active: 'downloads', jsonld: [crumbs([['Home', ''], ['Downloads', 'downloads.html']])],
  description: 'Download Riyeser Central for Windows 10 and 11, then add the programs you need. No account, no card.',
  body: (up) => `${bandHero({ title: 'Download Riyeser for Windows', lead: 'Get Riyeser Central, then add the programs you need.' })}
<section class="c" style="padding-top:44px">
  <div class="central-dl"><img src="${up}assets/apps/central.png" alt="">
    <div><h2>Riyeser Central</h2><p>The home screen and installer for Riyeser programs. It shows what else you can add and keeps everything up to date.</p></div>
    <span class="sep"></span>
    <div class="act"><a class="btn p big" href="${dl(prog('central'), up)}">${WINDL}</a><small>${WINLOGO} Windows 10 &amp; 11</small></div>
  </div>
  <div class="steps3" style="margin-top:40px">
    <div class="step"><span class="n">1</span>${li('download')}<div><h3>Download</h3><p>Get Riyeser Central for Windows.</p></div></div><span class="to">${ARR}</span>
    <div class="step"><span class="n">2</span>${li('monitor')}<div><h3>Install</h3><p>Open the file. It installs in a few seconds; no admin rights needed.</p></div></div><span class="to">${ARR}</span>
    <div class="step"><span class="n">3</span>${li('layers')}<div><h3>Add programs</h3><p>Choose and install the Riyeser programs you need.</p></div></div>
  </div>
</section>
<section class="c" style="padding-top:0">
  <h2 class="h2">Every program</h2><p class="sub">Or download a program on its own. Each one installs in one click and updates over the old version, so your information is kept.</p>
  ${grouped(PROGRAMS.filter((p) => p.id !== 'central'), (l) => l.map((p) => `<div class="dl">${iconBox(p, up)}<div><h3>${esc(p.name)} ${badgeOf(p)}</h3><p>${esc(p.one)} <a class="more" href="${up}programs/${p.id}.html">More</a></p>${p.comesWith ? `<p class="cprice">Comes with <a class="more" href="${withHref(p, up)}">${esc(withName(p))}</a>. No separate price: it switches on when your business has ${esc(withName(p))}.</p>` : p.free ? '' : `<p class="cprice">${priceTag(p)}</p>`}</div>${p.file ? `<a class="btn p" href="${dl(p, up)}">${WINLOGO} Download</a>` : `<a class="btn s" href="${dl(p, up)}">${p.link ? esc(p.linkLabel) : 'Early access'}</a>`}</div>`).join(''), (t) => `<h3 class="ghead">${esc(t)}</h3>`)}
  <div class="note" style="margin-top:26px"><b>Windows says “Windows protected your PC”?</b> Click <b>More info</b>, then <b>Run anyway</b>. Our installers aren't code-signed yet, which is why Windows asks. Each program installs just for you with no admin rights. The <a class="more" href="${up}help/start.html">Getting started guide</a> covers installing, updates and your licence.</div>
</section>
${ctaBlock(up, 'Need a hand getting started?', 'Our step-by-step guides use the same button names you see on screen.')}`,
});

// ---------- pricing ----------
// Every number comes from PRICE and PLANS (website/prices.mjs). The calculator uses planPrice (the same sums as
// riyeser_plan in team-chat.sql, which billing and HQ use).
{
  const P = PRICE;
  const ROWS = [
    ['invoices', 'Invoices', 'invoices', 'Quotes, invoices, customers and getting paid. Included in Accounting Basics and Plus. Businesses that used it free before keep it free.'],
    ['pdf', 'PDF Plus', 'pdf', 'Open, fill in, sign, combine and edit PDFs, and convert to and from Word, Excel and images. Businesses that used it free before keep it free.'],
    ['documents', 'Documents', 'documents', 'Scan, file and find every office document, with OCR search and folder access. Businesses that used it free before keep it free.'],
    ['basic', 'Accounting Basics', 'accounting-basics', 'Invoices, quotes, customers, stock, money in and out, GST and profit &amp; loss.'],
    ['plus', 'Accounting Plus', 'accounting', 'Everything in Basics, plus bank reconciliation, statement import, BAS, journals, jobs and budgets. You pay for Plus <b>instead of</b> Basics, never both.'],
    ['bookings', 'Bookings', 'bookings', 'Jobs, appointments and table bookings on one calendar.'],
    ['estimate', 'Riyeser Estimate', 'estimate', 'Measure jobs on a plan, a photo or the map, and turn them into quotes.'],
    ['calls', 'Riyeser Link Chat', 'link', `Team chat: channels, direct messages and ${STORAGE_GB.link} GB of space for files shared in chat (not hosting).`],
    ['payroll', 'Payroll', 'payroll', 'Time clock, timesheets, pay runs, payslips and leave. Staff who only clock in or see their payslips are free.'],
    ['pos', 'POS', 'pos', 'Point-of-sale software for shops, cafés and restaurants. Every sale goes into your books.'],
    ...(ASBUILT ? [['as_built', 'As Built', 'services', 'Services on your drawings, for the building industry. Doesn\'t need Accounting.']] : []),
  ];
  const FREE = [['central', 'Riyeser Central', 'Your home screen, and it installs and updates the rest']];
  const NAMES = Object.fromEntries(ROWS.map(([m, n]) => [m, n]));
  page({
    path: 'pricing.html', title: 'Riyeser pricing — free tools, Pro Tools and Business Suite', active: 'pricing', jsonld: [crumbs([['Home', ''], ['Pricing', 'pricing.html']]), ...pricingLd()],
    description: `All prices in US dollars, per business per month. Riyeser Central is free forever. Pro Tools (Invoices, Accounting Basics, PDF, Documents and Riyeser Estimate) is ${usd(COLLECTION_PRICE.pro)} a month and Business Suite (Accounting Plus, Bookings, Riyeser Link Chat, Payroll and POS) ${usd(COLLECTION_PRICE.business)}: the founding price for the first ${FOUNDING.places} businesses. ${P.users_included} users included in each plan. Every paid program is free for 90 days, no card.`,
    body: (up) => `
${pricingTop(up)}
<section class="c" style="padding-bottom:10px">
  <h2 class="h2" style="margin-top:44px">Price list</h2>
  <div class="ptable-wrap"><table class="ptable plist">
    <thead><tr><th>Program</th><th>Price per business</th></tr></thead>
    <tbody class="gh">
      <tr class="grp"><th colspan="2">${esc(FREE_HEAD)} <span class="swipe" aria-hidden="true">Swipe for more →</span></th></tr></tbody>
    <tbody class="gcards">
      ${FREE.map(([id, n]) => `<tr data-free="${id}"><td><span class="pn">${appImg(id, up, 'ti')}<span><b>${n}</b>${freeInfo(id)}${inclDetails(id, n)}</span></span></td><td class="pr"><b>Free forever</b><small>No user charges</small></td></tr>`).join('')}
    </tbody><tbody class="gh">
      <tr class="grp"><th colspan="2">${esc(PAID_HEAD)} <span class="gnote">${esc(USERS_NOTE)}</span> <span class="swipe" aria-hidden="true">Swipe for more →</span></th></tr></tbody>
    <tbody class="gcards">
      ${ROWS.map(([m, n, id, d]) => m === 'link-office'
        ? `<tr id="link-office" data-row="link-office"><td><span class="pn">${appImg(id, up, 'ti')}<span><b>${n}</b><small>${d}</small>${inclDetails(id, n)}</span></span></td><td class="pr"><b class="with">With Riyeser Link Chat</b><small>No separate price: it comes with <a href="#link">Riyeser Link Chat</a></small></td></tr>`
        : `<tr${m === 'calls' ? ' id="link"' : ''} data-row="${m}"><td><span class="pn">${appImg(id, up, 'ti')}<span><b>${n}</b><small>${d}</small>${inclDetails(id, n)}</span></span></td><td class="pr"><b>${esc(planName(m))}</b> ${usd(P[m])} a month<small>${m === 'estimate' ? 'Shares the Pro Tools free trial<br>' : ''}${inclOf(m).join('<br>')}<br>${esc(foundingNote(m))}</small>${buyBtns(m, 'row')}</td></tr>`).join('')}
    </tbody></table></div>
  <details class="phfold addfold" open><summary>Good to know: users, tills, your accountant, companies and paying yearly</summary>
  <div class="addon"><div class="big">➕</div><div><b>Good to know</b><ul class="gk">
    <li><b>Two plans:</b> <b>Pro Tools</b> (${PLANS[0].programs.map((m) => NAMES[m]).join(', ')}) is ${usd(COLLECTION_PRICE.pro)} a month, and <b>Business Suite</b> (${PLANS[1].programs.map((m) => NAMES[m]).join(', ')}) is ${usd(COLLECTION_PRICE.business)} a month. Choose any program and you get every program in its plan.</li>
    <li><b>Founding price:</b> the first ${FOUNDING.places} businesses that pay get ${usd(COLLECTION_PRICE.pro)} and ${usd(COLLECTION_PRICE.business)} for their first ${FOUNDING.months} months. After that, Pro Tools is ${usd(COLLECTION_LIST.pro)} and Business Suite ${usd(COLLECTION_LIST.business)} a month.</li>
    <li><b>Users:</b> each plan includes ${P.users_included} users, then <b>${usd(P.extra_user)} a month</b> for each extra user of that plan. Users are the people who use it: who signs in to the books, whose calendar is booked, who chats in Riyeser Link Chat, and who runs pay or approves timesheets.</li>
    <li><b>Payroll:</b> unlimited employees. Staff who only clock in or see their payslips are free.</li>
    <li><b>POS:</b> unlimited cashiers, with ${P.tills_included} registers (checkout counters) included. Each extra register is <b>${usd(P.extra_till)} a month</b>. Multi-branch (several shops in one account) is coming soon, priced separately.</li>
    <li><b>Your accountant is free:</b> one login for your accountant or bookkeeper, which doesn't count as a user.</li>
    <li><b>Another company</b>, trust or client's books in Accounting: <b>${usd(P.extra_company)} a month</b> each.</li>
    <li><b>Pay yearly:</b> pay for 10 months and get 12 (2 months free).</li>
    <li><b>Every paid program is free for 90 days</b>, no card.</li></ul></div></div>
  </details>
</section>

<section class="c" id="calc">
  <details class="phfold" open><summary>Work out your price (calculator)</summary>
  <div class="calc">
    <div><h2>Work out your price</h2><p class="muted">Tick the programs you want and say how many use each one.</p>
      <div class="cmods">${PLANS.map((pl) => `<div class="cmod" data-row="${pl.id}"><label class="check"><input type="checkbox" data-m="${pl.id}"${pl.id === 'pro' ? ' checked' : ''}> ${esc(pl.name)} <small class="muted">${usd(pl.founding)}</small></label>
        <small class="muted cplan">${esc(pl.programs.map((m) => NAMES[m]).join(', '))}</small>
        <div class="users sm" data-for="${pl.id}"><span class="ul">Users</span><button type="button" data-step="-1" aria-label="${esc(`Fewer users for ${pl.name}`)}">−</button><input type="number" min="1" max="500" value="${P.users_included}" data-u="${pl.id}" aria-label="${esc(`Users for ${pl.name}`)}"><button type="button" data-step="1" aria-label="${esc(`More users for ${pl.name}`)}">+</button></div>
        ${pl.id === 'business' ? `<div class="users sm" data-for="tills"><span class="ul">POS registers</span><button type="button" data-step="-1" aria-label="Fewer registers">−</button><input type="number" min="1" max="100" value="${P.tills_included}" data-u="tills" aria-label="POS registers"><button type="button" data-step="1" aria-label="More registers">+</button></div>` : ''}</div>`).join('')}</div>
      <p class="muted small" id="usersmax" hidden>More than 500 users? <a class="more" href="/link/?contact">Contact us</a> for a price.</p>
      <p class="muted" style="margin:10px 0 4px">Companies in Accounting</p>
      <div class="users"><button type="button" data-c="-1" aria-label="Fewer companies">−</button><input id="cos" type="number" min="1" max="200" value="1" aria-label="Number of companies"><button type="button" data-c="1" aria-label="More companies">+</button></div>
      <label class="yr" style="margin-top:12px"><input id="yearly" type="checkbox"> Pay yearly <span id="yrsave">(2 months free)</span></label></div>
    <div class="out"><ul class="brk" id="per"></ul><div class="total" id="total"></div><div class="muted" id="note"></div><div class="ebline" id="eb"></div>
      <div class="buybtns calcbtns" id="calcbuy"><a class="btn s" id="calcfree" href="${BUY_LINK(PLANS[0].mods.join(','), false)}">Start your free trial</a><a class="btn p" id="calcpay" href="${BUY_LINK(PLANS[0].mods.join(','), true)}">Buy this plan</a></div>
      <p class="muted small" style="margin:10px 0 0">All prices in US dollars. Pay by bank transfer, or by PayPal (card or PayPal balance) where it is offered when you buy.</p></div>
  </div>
  </details>
</section>

<section class="c" id="accounting">
  <h2 class="h2">Accounting Basics or Accounting Plus?</h2>
  <details class="phfold" open><summary>Compare Basics and Plus</summary>
  ${editionsBlock(up)}
  <h3 class="cmp-h">Feature by feature</h3>
  ${ACC_CMP(up)}
  </details>
</section>

${ASBUILT ? `<section class="c" id="as-built" style="padding-top:0">
  <h2 class="h2">For the building industry</h2><p class="sub">As Built is a separate program for trades and construction. It doesn't need Accounting.</p>
  <div class="plans eds"><div class="plan best"><span class="tag">Free for 90 days</span><div class="k">${appImg('services', up)}As Built</div>
    <div class="price">${usd(P.as_built)}<small> a month per business · with Pro Tools · ${P.users_included} users included</small></div><p>Map every cable, pipe and duct on your drawings as it goes in, with inspections, test results and photos.</p>
    ${buyBtns('as_built')}<div class="ctas" style="justify-content:flex-start;margin-top:10px"><a class="btn s" href="${up}programs/services.html">About As Built ${ARR}</a></div></div></div>
</section>` : ''}

<section class="c faq" style="max-width:860px">
  <h2 class="h2">Questions</h2>
  <details class="phfold" open><summary>Show the questions ▾</summary>
  <details open><summary>Is it per person?</summary><p>No — per business. Each plan is one price for the whole business, with ${P.users_included} users included. After that, each extra user is ${usd(P.extra_user)} a month for that plan. For example, a business with 7 people on Business Suite (Accounting Plus, Bookings, Riyeser Link Chat, Payroll and POS):</p><ul class="ex"><li>Business Suite: ${usd(COLLECTION_PRICE.business)}, with ${P.users_included} users included</li><li>2 extra users at ${usd(P.extra_user)} each = ${usd(2 * P.extra_user)}</li><li>Total: <b>${usd(COLLECTION_PRICE.business + 2 * P.extra_user)} a month</b></li></ul><p>Payroll employees who only clock in or see their payslips are free, POS cashiers are unlimited, and your accountant signs in free.</p></details>

  <details><summary>Why US dollars?</summary><p>Riyeser is used by businesses in more than one country, so one price in one currency keeps it simple and fair for everyone. Your bank or card changes it into your own currency when you pay. Your bill shows the exact amount in US dollars before you pay.</p></details>
  <details><summary>Basics or Plus?</summary><p>Accounting Basics comes with Pro Tools (${usd(COLLECTION_PRICE.pro)} a month): invoices, stock and simple money in and out. Accounting Plus comes with Business Suite (${usd(COLLECTION_PRICE.business)} a month): bank reconciliation, BAS, journals, jobs and budgets, plus Bookings, Riyeser Link Chat, Payroll and POS. Plus includes everything in Basics, and your books carry straight over when you move up.</p></details>
  <details><summary>Are the free programs really free?</summary><p>Yes. Riyeser Central is free forever, and so are the Free Tools that open in your browser, with no card, no time limit and no user charges. The paid programs are optional: add them only if you need them.</p></details>
  <details><summary>Is Riyeser Link Chat free?</summary><p>Riyeser Link Chat comes with Business Suite (${usd(COLLECTION_PRICE.business)} a month, ${P.users_included} users included, free for 90 days). It covers team chat (channels and direct messages) and ${STORAGE_GB.link} GB of space for files shared in chat. Businesses that already used Riyeser Link Chat get 90 free days from the change. If it isn't paid after that, your chats stay and can still be read; only sending new messages waits until Riyeser Link Chat is added from your Riyeser home page. Nothing is deleted.</p></details>
  <details><summary>How does the free trial work?</summary><p>Every paid program — Accounting Basics, Accounting Plus, Bookings, Riyeser Link Chat, Payroll, POS and Riyeser Estimate${ASBUILT ? ', and As Built for the building industry' : ''} — is free for 90 days. Each plan has one free trial: every program in it shares the same 90 days, so you can try them all together. No card. The programs show how many days are left, and when the trial ends nothing is deleted: you keep every record and can still look and print; only adding new work waits for a licence.</p></details>
  <details><summary>What happens when the free part runs out?</summary><p>Nothing is deleted and nothing is charged. Everything you made stays and can still be opened, and quotes, payments and reports keep working. Only new invoices (Basics), new till sales (POS), new messages (Riyeser Link Chat) or that program's screens (the others) wait until you buy it. They unlock straight away.</p></details>
  <details><summary>How much file storage do I get in Riyeser Link Chat?</summary><p>${STORAGE_GB.link} GB of chat files per business. Owners and admins can see how much is used in Billing &amp; Subscription. This is only space for the files people send in Link chats (photos, PDFs, documents). It is not website hosting, email hosting or cloud backup. Nothing is ever deleted for you: when you're full, new uploads wait until you make room or contact Riyeser support.</p></details>
  <details><summary>Is hosting included?</summary><p>No. Riyeser programs run on your own PCs, and your company files stay with you. The file space in Riyeser Link Chat is only for files shared in chat. Website hosting and email hosting are not part of any plan. If Riyeser offers them later, they will be separate services with their own prices.</p></details>
  <details><summary>How do extra companies work?</summary><p>Your plan includes one company in Riyeser Accounting. Groups, trusts and bookkeepers can add more for ${usd(P.extra_company)} a month per extra company, with one sign-in. If you stop paying for one, its books stay — they open read-only until you add it back.</p></details>
  <details><summary>How does paying yearly work?</summary><p>Pay for 10 months and get 12: the yearly price is 10 times the monthly price, so 2 months are free.</p></details>
  <details id="founding"><summary>What is the founding price?</summary><p>The first ${FOUNDING.places} businesses that pay for Riyeser get Pro Tools for ${usd(COLLECTION_PRICE.pro)} a month and Business Suite for ${usd(COLLECTION_PRICE.business)} a month for their first ${FOUNDING.months} months. After those ${FOUNDING.months} months, and for every business after the first ${FOUNDING.places}, the price is ${usd(COLLECTION_LIST.pro)} a month for Pro Tools and ${usd(COLLECTION_LIST.business)} a month for Business Suite (or 10 months' worth a year: ${usd(COLLECTION_LIST.pro * 10)} and ${usd(COLLECTION_LIST.business * 10)}). Extra users (${usd(P.extra_user)}), extra POS registers (${usd(P.extra_till)}) and extra Accounting companies (${usd(P.extra_company)}) are the same for everyone.</p></details>
  <details><summary>Can I cancel?</summary><p>Yes, any time. Your programs keep working until the end of the time you've paid for. After that nothing is deleted: the records on your PC stay yours (with each program's daily backups), and Riyeser Link Chat messages can still be read. Only new work in that program waits until it's paid again. See <a class="more" href="${up}trust.html">Trust &amp; security</a>.</p></details>
  <details><summary>How do I buy?</summary><p>Press <b>Buy now</b> next to a program (or <b>Buy this plan</b> in the price calculator): you get its whole plan. Create your free Riyeser account, or sign in, and choose how many users and monthly or yearly. Then pay by <b>bank transfer</b>, or with <b>PayPal</b> where it is offered (a card or your PayPal balance; it renews by itself until you cancel), as shown when you buy. With bank transfer, we give you an invoice with the bank details and a reference, and the program switches on when the money arrives. Your free days aren't lost: paid time starts when your 90-day trial ends, unless you choose <b>Buy now: start my paid plan today</b>. Questions? Email <a class="more" href="mailto:${EMAIL}?subject=${encodeURIComponent('Buying Riyeser')}">${EMAIL}</a>.</p></details>
  </details>
</section>
<script>/* S2: on a phone the long parts start folded (a link to one of them opens it) */
if(matchMedia('(max-width: 640px)').matches)document.querySelectorAll('details.phfold').forEach(function(d){var keep=false;try{keep=!!location.hash&&(!!d.querySelector(location.hash)||d.parentNode.matches(location.hash))}catch(e){}if(!keep)d.open=false});</script>
${ctaBlock(up, 'Start free today', 'Install Riyeser Central — the free tools are yours to keep, and every paid program is free to start.')}
<script>(function(){var P=${JSON.stringify(P)},PL=${JSON.stringify(PLANS)},c=document.getElementById('cos'),y=document.getElementById('yearly');
var planPrice=${planPrice.toString()};
function money(v){v=Math.round(v*100)/100;return 'US$'+v.toLocaleString('en-AU',{minimumFractionDigits:v%1?2:0,maximumFractionDigits:2})}
function li(t,v,cls){var l=document.createElement('li');if(cls)l.className=cls;var a=document.createElement('span');a.textContent=t;var b=document.createElement('b');b.textContent=v;l.appendChild(a);l.appendChild(b);return l}
function box(m){return document.querySelector('[data-m='+m+']')}
function ubox(m){return document.querySelector('[data-u='+m+']')}
function plural(n,one,many){return n+' '+(n===1?one:many)}
// M1: whole numbers from 1 to the most; the box shows what's charged (a blank box waits until you leave it)
function whole(el,max,soft){var raw=String(el.value).trim(),v=Math.round(Number(raw));if(el.dataset.u){if(Number(raw)>max)el.dataset.over=1;else if(Number(raw)<max)delete el.dataset.over;document.getElementById('usersmax').hidden=!document.querySelector('[data-u][data-over]')}
  if(raw===''||!isFinite(v)){if(!soft)el.value=1;return 1}v=Math.max(1,Math.min(max,v));if(String(v)!==raw&&(!soft||Number(raw)>max||Number(raw)<1||/[.,e]/i.test(raw)))el.value=v;return v}
function draw(){
  var mods=[].slice.call(document.querySelectorAll('[data-m]')).filter(function(x){return x.checked}).map(function(x){return x.dataset.m});
  [].slice.call(document.querySelectorAll('.cmod')).forEach(function(r){r.classList.toggle('on',mods.indexOf(r.dataset.row)>=0)});
  var users={},tills=whole(ubox('tills'),100,true);mods.forEach(function(m){users[m]=whole(ubox(m),500,true)});
  var k=whole(c,200,true),pl=planPrice(P,PL,mods,users,tills),list=planPrice(P,PL,mods,users,tills,false),per=document.getElementById('per');per.innerHTML='';
  pl.lines.forEach(function(l){var bits=[];if(l.extraUsers)bits.push(plural(l.extraUsers,'extra user','extra users')+' × '+money(P.extra_user));if(l.extraTills)bits.push(plural(l.extraTills,'extra register','extra registers')+' × '+money(P.extra_till));
    per.appendChild(li(l.name+' ('+money(l.price)+(bits.length?' + '+bits.join(' + '):', '+P.users_included+' users included'+(l.plan==='business'?', '+P.tills_included+' registers':''))+')',money(l.monthly)))});
  var cos=pl.mods.length?(k-1)*P.extra_company:0;
  if(cos)per.appendChild(li((k-1)+' extra compan'+(k-1>1?'ies':'y')+' × '+money(P.extra_company),money(cos)));
  var m=pl.total+cos,t=document.getElementById('total'),note=document.getElementById('note'),eb=document.getElementById('eb');
  var u=pl.plans.filter(function(x){return users[x]!==P.users_included}).map(function(x){return x+':'+users[x]}).join(',');
  var q='/link/?signup&add='+pl.mods.join(',')+(u?'&u='+u:'')+(tills!==P.tills_included&&pl.plans.indexOf('business')>=0?'&tills='+tills:'')+(y.checked?'&period=yearly':''),cb=document.getElementById('calcbuy');
  cb.hidden=!pl.mods.length;document.getElementById('calcfree').href=q;document.getElementById('calcpay').href=q+'&buy=1';
  if(!pl.mods.length){per.appendChild(li('Free tools only','US$0'));t.textContent='US$0 a month';note.textContent='Central and the Free Tools are free forever.';eb.textContent='';return}
  var ys=document.getElementById('yrsave');if(ys)ys.textContent='('+money(m*10)+' a year, saving '+money(m*2)+')';
  if(y.checked){t.textContent=money(m*10)+' a year';note.textContent='Instead of 12 × '+money(m)+' = '+money(m*12)+': you save '+money(m*2)+'. Per business, before any local tax.'}
  else{t.textContent=money(m)+' per business/month';note.textContent='After the 90-day free trial. Per business, not per person, before any local tax.'}
  eb.textContent='Founding price for the first ${FOUNDING.places} businesses, for ${FOUNDING.months} months. After that: '+money((list.total+cos)*(y.checked?10:1))+(y.checked?' a year.':' a month.');
}
document.querySelectorAll('[data-step]').forEach(function(x){x.addEventListener('click',function(){var el=x.parentNode.querySelector('[data-u]'),mx=+el.max;el.value=Math.max(1,Math.min(mx,whole(el,mx)+parseInt(x.dataset.step,10)));var cb=box(el.dataset.u==='tills'?'business':el.dataset.u);if(!cb.checked)cb.checked=true;draw()})});
document.querySelectorAll('[data-c]').forEach(function(x){x.addEventListener('click',function(){c.value=Math.max(1,Math.min(200,whole(c,200)+parseInt(x.dataset.c,10)));draw()})});
document.querySelectorAll('[data-u]').forEach(function(el){el.addEventListener('change',function(){whole(el,+el.max);draw()});el.addEventListener('input',function(){draw()})});
c.addEventListener('change',function(){whole(c,200);draw()});
document.querySelectorAll('[data-m]').forEach(function(x){x.addEventListener('change',draw)});
c.addEventListener('input',function(){draw()});y.addEventListener('change',function(){draw()});draw()})()</script>`,
  });
}

// ---------- what works today: the feature register as a page (content/features.mjs) ----------
const infoPage = ({ path, title, h1, lead, description, body, eyebrow = '' }) => page({ path, title, description, active: '',
  jsonld: [crumbs([['Home', ''], [h1, path]])], body: (up) => `${bandHero({ eyebrow, title: esc(h1), lead: esc(lead) })}${body(up)}` });
infoPage({
  path: 'features.html', title: 'What works today: Riyeser feature register', h1: 'What works today', eyebrow: 'Feature register',
  lead: 'Every Riyeser program, what it does, where it runs, whether it needs the internet, and what isn\'t ready yet.',
  description: 'The Riyeser feature register: each program\'s features marked Available, Beta, Planned or Not supported, with where it runs and whether it needs the internet.',
  body: (up) => `<section class="c blk first">
  <div class="legend">${Object.entries(STATUS).map(([k, s]) => `<p>${stBadge(k)} ${esc(s.note)}</p>`).join('')}</div>
  <p class="muted small">Checked against the programs themselves on ${esc(CHECKED.date)} (release ${esc(CHECKED.release)}). "Available" means it is in that release; it is not a promise that it suits every business. Tax and payroll rules have not been independently checked.</p>
  <nav class="jump" aria-label="Programs on this page">${PROGRAMS.filter((p) => FACTS[p.id]).map((p) => `<a href="#${p.id}">${appImg(p.id, up, 'ji')}${esc(p.short === 'Central' ? 'Central' : p.short)}</a>`).join('')}</nav>
</section>
${PROGRAMS.filter((p) => FACTS[p.id]).map((p) => `<section class="c blk reg-sec" id="${p.id}"><div class="reg-head">${appImg(p.id, up, 'ri')}<div><h2>${esc(p.name)}</h2><p class="muted">${esc(FACTS[p.id].runs)} · ${esc(FACTS[p.id].net)}</p></div><a class="more" href="${up}programs/${p.id}.html">About ${esc(p.short === 'Central' ? 'Central' : p.short)} ${ARR}</a></div>
  ${regRows(FEATURES.filter((f) => f[0] === p.id))}</section>`).join('')}
<section class="c blk" id="compare-accounting"><h2 class="h2">Accounting Basics or Accounting Plus?</h2>${ACC_CMP(up)}</section>
<section class="c blk"><p class="note">See something here that doesn't match the program? Email <a class="more" href="mailto:${EMAIL}?subject=${encodeURIComponent('Feature register')}">${EMAIL}</a> and we'll fix it.</p></section>`,
});

// ---------- trust & security: only what the code shows (no encryption, compliance or certification claims) ----------
{
  const ONLINE = [
    ['Your Riyeser account', 'Your name, email address and business details, when you create an account', 'Riyeser\'s online database (Supabase)'],
    ['Riyeser Link Chat', 'Chat messages, files shared in chat (up to 20 GB per business) and who is in your team, so everyone sees them on every device', 'Riyeser\'s online database'],
    ['Online connections', 'Bookings, orders and enquiries from your website wait in your online post box until your PC collects them; the prices, stock and available times you choose to publish', 'Riyeser\'s online database'],
    ['Your plan and linked PCs', 'Which programs your business has, and for each linked PC its name and the Riyeser programs and versions on it', 'Riyeser\'s online database'],
    ['Downloads', 'Which program and release, the country, and the page the button was on. No IP address or browser details', 'Riyeser\'s online database'],
    ['Website visits', 'The page, the site you came from, phone/tablet/desktop, browser, language and region. No cookies, and nothing is sent when your browser asks not to be tracked', 'Riyeser\'s online database'],
    ['Support requests', 'What you write to us, and any screenshot or details you choose to send', 'Riyeser\'s online database'],
    ['Free trials', 'Only when online, with no account: an anonymous, one-way PC code (made from Windows\' own PC number, which never leaves the PC), which free trial, its start date, when the PC was first and last seen, and the program version. It keeps a free trial\'s date when Riyeser is reinstalled, and it can\'t identify a person. No names, emails or business data', 'Riyeser\'s online database'],
  ];
  const LOCAL = ['Accounting Basics and Plus, Invoices, Bookings, POS and Estimate: your company file, on your PC',
    'Riyeser Payroll: staff, pay rates, bank details, timesheets and payslips, on the PC that runs it', 'Riyeser Documents: your documents, in ordinary Windows folders on your PC or a shared network folder you choose',
    'Riyeser PDF Plus: your PDFs stay where they are'];
  infoPage({
    path: 'trust.html', title: 'Trust & security — Riyeser', h1: 'Trust & security', eyebrow: 'Your data',
    lead: 'Where your records are kept, what goes online and why, backups, leaving, and what Riyeser support can and can\'t see.',
    description: 'Where Riyeser keeps your records: on your own PC for books, payroll and documents; online only for your account, Riyeser Link Chat and Online connections. Backups, export and support access.',
    body: (up) => `<section class="c blk first trust">
  <div class="tcards">
    <a class="tcard" href="#local"><b class="tc-h">On your PC</b><p>Your books, payroll and documents</p></a>
    <a class="tcard" href="#online"><b class="tc-h">Online</b><p>Your account, Riyeser Link Chat and website connections</p></a>
    <a class="tcard" href="#backups"><b class="tc-h">Backups</b><p>A copy every day, on your PC</p></a>
    <a class="tcard" href="#leaving"><b class="tc-h">Export and leaving</b><p>Your records stay yours</p></a>
    <a class="tcard" href="#support"><b class="tc-h">Support access</b><p>What Riyeser staff can and can't see</p></a>
    <a class="tcard" href="#security"><b class="tc-h">Security</b><p>What we do, and what we don't claim</p></a>
  </div>
</section>
<section class="c blk" id="local">${shead('What stays on your PC', 'The Windows programs keep your records on your own computer. They are not uploaded to Riyeser.')}
  <ul class="ticks">${LOCAL.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
  <p class="muted" style="margin-top:14px">Riyeser Documents can keep its library on a shared network folder for the office. Emailing an invoice, quote or payslip goes through your own email settings, straight to the person you send it to.</p></section>
<section class="c blk" id="online">${shead('What goes online, and why', 'Only these things leave your PC. They are kept in Riyeser\'s online database, run on Supabase.')}
  <div class="ptable-wrap" tabindex="0" role="region" aria-label="What goes online"><table class="ptable stack"><thead><tr><th scope="col">What</th><th scope="col">What is kept online</th></tr></thead>
  <tbody>${ONLINE.map(([a, b]) => `<tr><th scope="row">${esc(a)}</th><td data-label="Kept online">${esc(b)}</td></tr>`).join('')}</tbody></table></div></section>
<section class="c blk" id="backups">${shead('Backups', 'Each Windows program backs itself up.')}
  <ul class="ticks"><li>A backup every day, into <b>Documents\\Riyeser\\&lt;program&gt;\\Backups</b> on your PC. The last 30 are kept. Press <b>Back up now</b> any time.</li>
  <li>Restoring shows what's in the backup first, and saves a copy of your records as they are now before putting the backup back.</li>
  <li>Backups stay on your PC and aren't sent to Riyeser. Copy the Backups folder to a USB drive or your own cloud storage so a broken PC doesn't take them with it.</li></ul></section>
<section class="c blk" id="leaving">${shead('Export, cancelling and leaving')}
  <ul class="ticks"><li>Print or export reports to CSV (for Excel), and save invoices, quotes and payslips as PDFs.</li>
  <li>When a trial ends or you cancel, nothing is deleted. Paid programs keep working until the end of the time you've paid for; then new work waits until it's paid again.</li>
  <li>The records on your PC are yours to keep, with their backups, whatever happens to your plan.</li>
  <li>To close your Riyeser account, or to ask what we hold about you, email <a class="more" href="mailto:${EMAIL}?subject=${encodeURIComponent('My Riyeser account')}">${EMAIL}</a>.</li></ul></section>
<section class="c blk" id="support">${shead('What Riyeser support can and can\'t see')}
  <div class="two-col"><div><h3>Support can see</h3><ul class="ticks"><li>Your account, business details and plan</li><li>Which Riyeser programs and versions are on your linked PCs</li><li>Your support requests and our replies</li></ul></div>
  <div><h3>Support tools don't show</h3><ul class="ticks no"><li>Your books, invoices and customers (they're on your PC)</li><li>Payroll, pay rates and bank details (on your PC)</li><li>Your documents (on your PC)</li><li>Your Riyeser Link Chat messages</li></ul></div></div>
  <p class="muted">Riyeser staff sign in with two-step sign-in, and what they do in Riyeser's support tools is recorded.</p></section>
<section class="c blk" id="security">${shead('Security')}
  <ul class="ticks"><li>Owners and admins of a business use two-step sign-in (a code from an app) for admin screens in Riyeser Link Chat.</li>
  <li>Each business only sees its own team, chats and connections.</li>
  <li>Website keys for Online connections only work on the web addresses you list, and secret keys are refused in a browser.</li>
  <li>Company files on your PC are ordinary files: Riyeser doesn't encrypt them. Protect the PC with a Windows password and, where you can, Windows device encryption (BitLocker).</li>
  <li>Riyeser doesn't hold security or privacy certifications yet, and doesn't claim any.</li>
  <li>Our Windows installers aren't code-signed yet, so Windows may warn you when you install. Download them only from riyeser.com.</li>
  <li>Found a security problem? Email <a class="more" href="mailto:${EMAIL}?subject=${encodeURIComponent('Security')}">${EMAIL}</a>.</li></ul>
  <p class="muted small">There is no public service status page yet. If Riyeser Link Chat or Online connections seem down, check the <a class="more" href="${up}help.html">Help Centre</a> or email us. Read the <a class="more" href="${up}terms.html">terms of use</a>.</p></section>`,
  });
}

// ---------- hardware: what's supported, and honestly what hasn't been tested ----------
infoPage({
  path: 'hardware.html', title: 'Hardware that works with Riyeser', h1: 'Hardware', eyebrow: 'Compatibility',
  lead: 'Receipt printers, scanners and card machines: how each one connects today, and what has been tested.',
  description: 'Which receipt printers, barcode scanners, card machines and scanners work with Riyeser programs, how they connect, and what has been tested.',
  body: (up) => `<section class="c blk first">
  <p class="note"><b>No device has been formally tested and listed yet.</b> The table says how each kind of device connects today. Before you buy hardware for Riyeser, ask us at <a class="more" href="mailto:${EMAIL}?subject=${encodeURIComponent('Hardware question')}">${EMAIL}</a>, and tell us what works for you so we can add it.</p>
  <div class="ptable-wrap" tabindex="0" role="region" aria-label="Hardware" style="margin-top:22px"><table class="ptable stack"><thead><tr><th scope="col">Device</th><th scope="col">How it works today</th><th scope="col">Program</th><th scope="col">Tested models</th></tr></thead>
  <tbody>${HARDWARE.map(([a, b, c, d]) => `<tr><th scope="row">${esc(a)}</th><td data-label="How it works today">${esc(b)}</td><td data-label="Program">${esc(c)}</td><td data-label="Tested models">${esc(d)}</td></tr>`).join('')}</tbody></table></div>
  <p class="muted small" style="margin-top:14px">Every program needs a PC with Windows 10 or 11. Riyeser Link Chat also works in a web browser and on phones. Mac and Linux aren't supported.</p>
</section>`,
});

// ---------- countries: what the programs set up, not confirmed compliance ----------
infoPage({
  path: 'countries.html', title: 'Countries: Australia, New Zealand, Fiji & More — Riyeser', h1: 'Countries', eyebrow: 'Worldwide',
  lead: 'Riyeser is for small businesses anywhere, priced in US dollars. Pick your country when you set up, and Riyeser fills in a starting point for your tax, currency and dates.',
  description: 'Choose your country in Riyeser: tax name, rate and tax number label, currency, financial year, date format and time zone filled in for you to check. Not confirmed compliance.',
  body: (up) => `<section class="c blk first">
  <p class="note"><b>These are settings, not a promise that your tax or payroll is right.</b> Tax and payroll rules in the programs have not been independently checked against each country's current rules. Have your accountant check your setup before you rely on it, and check pay rates before you pay staff.</p>
  <div class="ctry-set">
  <h2 class="h2" style="margin-top:28px">Choose your country when you set up</h2>
  <p>In Riyeser Accounting, Invoices, POS and Bookings (they share one company file), you pick your business's country when you set up, from 249 countries, or <b>Other / set up myself</b>. Riyeser fills in a starting point:</p>
  <ul class="ticks"><li>tax name, rate and tax number label</li><li>currency</li><li>financial year</li><li>date format and time zone</li></ul>
  <p>Nothing is saved until you have reviewed it and pressed <b>Confirm these settings</b>. You can change anything later under <b>Setup → Country &amp; tax</b>, and add your own tax codes. <b>Rates are a starting point only: check them with your accountant or tax office.</b> Invoices you have already made keep the tax they were saved with.</p>
  <ul class="ticks"><li><b>United States:</b> there is no national sales tax rate, so you add your state and local sales tax rates yourself.</li>
    <li><b>Fiji:</b> VAT is filled in at 12.5% (the rate from 1 August 2025). If a rate changes, you can move your tax code to the new rate for new transactions, and an older quote asks how to invoice it: today's rate with the extra tax, today's rate with the same total, or the rate it was quoted at.</li>
    <li><b>Payroll:</b> from version 2.8, Riyeser Payroll asks your country when it's set up: Australia (PAYG and super, beta), New Zealand (PAYE and KiwiSaver, beta), Fiji (PAYE and FNPF), or another country where you enter the tax brackets. Single Touch Payroll and payday filing are not made here.</li></ul>
  <p class="muted">New in the November 2026 release: update through Riyeser Central. A company file made before it keeps its Australian set-up until you choose a country.</p></div>
  <div class="ptable-wrap" tabindex="0" role="region" aria-label="Countries" style="margin-top:22px"><table class="ptable ctable stack"><thead><tr><th scope="col">Area</th><th scope="col">Australia</th><th scope="col">New Zealand</th><th scope="col">Fiji</th><th scope="col">Other countries</th></tr></thead>
  <tbody>${COUNTRIES.map(([a, ...v]) => `<tr><th scope="row">${esc(a)}</th>${v.map((x, i) => `<td data-label="${['Australia', 'New Zealand', 'Fiji', 'Other countries'][i]}">${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <h2 class="h2" style="margin-top:40px">Everywhere else</h2>
  <p>Every program works in any country, and the free programs have no limits. The programs and help are in English (Australian spelling). See <a class="more" href="${up}features.html">what works today</a> for each program.</p>
</section>`,
});

// ---------- release notes: what's in the newest release ----------
// The version table is built in (FACTS). The recent-releases list is refreshed in the browser from the site's own
// /releases.json (written by the release workflow); if that isn't there yet it falls back to the releases API. Only
// the tag and date are shown - no outside link - so the page never points people off riyeser.com.
infoPage({
  path: 'releases.html', title: 'Release Notes: Program Versions & Updates — Riyeser', h1: 'Release notes', eyebrow: 'Updates',
  lead: 'Which version of each Riyeser program is in the newest release. Riyeser Central installs updates for you.',
  description: 'The newest Riyeser release and the version of each Windows program in it: Central, Accounting, Invoices, Bookings, POS, Estimate, Payroll, Documents, PDF and Link.',
  body: (up) => `<section class="c blk first">
  <h2 class="h2">Release ${esc(CHECKED.release)}</h2>
  <div class="ptable-wrap" tabindex="0" role="region" aria-label="Program versions" style="margin-top:16px"><table class="ptable stack"><thead><tr><th scope="col">Program</th><th scope="col">Version</th></tr></thead>
  <tbody>${PROGRAMS.filter((p) => FACTS[p.id]).map((p) => `<tr><th scope="row"><a class="more" href="${up}programs/${p.id}.html">${esc(p.name)}</a></th><td data-label="Version">${esc(FACTS[p.id].version)}</td></tr>`).join('')}</tbody></table></div>
  <div id="rel-live" hidden><h2 class="h2" style="margin-top:36px">Recent releases</h2><ul class="rel-list" id="rel-list"></ul></div>
  <p class="muted" style="margin-top:22px">Every installer is built and checked on Windows before it goes out, and Riyeser Central installs updates for you. Detailed notes on what changed in each release aren't published yet; the <a class="more" href="${up}help.html">Help Centre</a> covers the newest features.</p>
</section>
<script>(function(){if(!window.fetch)return;var get=function(u){return fetch(u).then(function(r){return r.ok?r.json():null})};
get('${up}releases.json').then(function(list){return (list&&list.length)?list:get('${GH_API(DOWNLOADS_REPO)}?per_page=8')}).then(function(list){if(!list||!list.length)return;
var ul=document.getElementById('rel-list');list.filter(function(r){return !r.draft&&r.published_at}).forEach(function(r){var li=document.createElement('li'),b=document.createElement('b');b.textContent=r.tag_name;li.appendChild(b);
var s=document.createElement('span');try{s.textContent=' · '+new Date(r.published_at).toLocaleDateString('en-AU',{day:'numeric',month:'long',year:'numeric'})}catch(e){}li.appendChild(s);ul.appendChild(li)});document.getElementById('rel-live').hidden=!ul.children.length}).catch(function(){})})()</script>`,
});

// ---------- help centre: a front page with search, and one guide per program (text in help.mjs) ----------
{
  const guides = (up) => guidesFor({ EMAIL, SERVICES_APP, up });
  const G0 = guides('');
  const gIcon = (g, up) => appImg(g.app, up);
  const gName = (g) => (g.id === 'accounting-basics' || g.id === 'accounting' ? `Accounting ${g.name.replace('Accounting ', '')}` : g.name);
  const countQ = (g) => g.groups.reduce((n, x) => n + x.items.length, 0);
  const plain = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
  const searchBox = (ph) => `<div class="hsearch-wrap">${SEARCH}<input class="hsearch" id="hq" type="search" placeholder="${ph}" autocomplete="off" aria-label="Search help"><button class="go" type="button" aria-label="Search" data-gosearch="1">${SEARCH}</button></div>`;
  // Every question in every guide, for the search box (title, guide, link, words).
  const INDEX = (up) => guides(up).flatMap((g) => g.groups.flatMap((grp) => grp.items.map(([id, q, a]) => [q, gName(g), g.app, `${up}help/${g.id}.html#${id}`, plain(a).slice(0, 400)])));
  const searchScript = (up) => `<script>(function(){var IX=${JSON.stringify(INDEX(up)).replace(/</g, '\\u003c')},box=document.getElementById('hq'),out=document.getElementById('hres');
function esc(t){return t.replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
box.addEventListener('input',function(){var t=box.value.trim().toLowerCase();if(!t){out.classList.remove('on');out.innerHTML='';return}
var w=t.split(/\\s+/),hits=IX.map(function(r){var q=r[0].toLowerCase(),all=(q+' '+r[1]+' '+r[4]).toLowerCase(),s=0;for(var i=0;i<w.length;i++){if(all.indexOf(w[i])<0)return null;s+=q.indexOf(w[i])>=0?3:1}return[s,r]}).filter(Boolean).sort(function(a,b){return b[0]-a[0]}).slice(0,8);
out.innerHTML=hits.length?hits.map(function(h){var r=h[1];return '<a href="'+r[3]+'"><img src="${up}assets/apps/'+r[2]+'.png" alt=""><span>'+esc(r[0])+'<small>'+esc(r[1])+'</small></span></a>'}).join(''):'<div class="none">Nothing matches that. Try another word, or email <a class="more" href="mailto:${EMAIL}">${EMAIL}</a>.</div>';out.classList.add('on')});
box.addEventListener('keydown',function(e){if(e.key==='Enter'){var a=out.querySelector('a');if(a)location.href=a.href}})})()</script>`;
  const contact = (up) => `<div class="contactbox"><div class="big">${MAIL}</div><div><h3>Still stuck? Ask a real person</h3><p>Email <a class="more" href="mailto:${EMAIL}?subject=${encodeURIComponent('Help with Riyeser')}">${EMAIL}</a>. Tell us which program, what you clicked and what you saw (a screenshot helps). Please don't send passwords, bank details or staff pay information.</p></div><a class="btn p" href="/link/?contact">${MAIL} Send us a message</a><a class="btn" href="mailto:${EMAIL}?subject=${encodeURIComponent('Help with Riyeser')}">Email us</a></div>`;

  page({
    path: 'help.html', title: 'Help Centre: Step-by-Step Program Guides — Riyeser', active: 'help', jsonld: [crumbs([['Home', ''], ['Help Centre', 'help.html']])],
    description: 'Step-by-step help for every Riyeser program, from accounting and point of sale to payroll, Riyeser Link Chat and connecting your website.',
    body: (up) => {
      const G = guides(up);
      const popular = G.flatMap((g) => g.groups.flatMap((grp) => grp.items.filter((it) => it[3]).map((it) => [g, it]))).filter((_, i) => i % 2 === 0).slice(0, 8);
      return `
${bandHero({ eyebrow: 'Help Centre', title: 'How can we help?', img: 'blueprint.webp', up, extra: `<div class="hres-wrap" style="margin-top:22px">${searchBox('Search help — e.g. password, payslip, update, sign a PDF')}<p style="margin-top:14px"><a class="btn p" href="${up}help/fix.html">🛠 Help me fix a problem</a></p><div class="hresults" id="hres"></div></div>` })}
<section class="c" style="padding-top:40px;padding-bottom:20px">
  <h2 class="sr-only">Guides by program</h2>
  <div class="hcats">${G.map((g) => `<a class="hcat" href="${up}help/${g.id}.html"><div>${g.id === 'start' ? li('rocket') : `<div class="icon" style="width:48px;height:48px;margin-bottom:12px">${gIcon(g, up)}</div>`}<h3>${esc(gName(g))}</h3><p>${esc(g.blurb || g.intro)}</p></div>${svg(LI.chev, 'chev')}</a>`).join('')}</div>
</section>
<section class="c" style="padding-top:30px;max-width:1000px">
  <h2 class="h2" style="font-size:34px">Frequently asked questions</h2>
  <div class="faq" style="margin-top:18px">${popular.map(([g, [id, q, a]]) => `<details><summary>${q}</summary>${a}<p><a class="more" href="${up}help/${g.id}.html#${id}">More in the ${esc(gName(g))} guide ${ARR}</a></p></details>`).join('')}</div>
</section>
<section class="c" style="padding-top:8px;max-width:1000px">${contact(up)}</section>
${searchScript(up)}
<script>/* old Help Centre links (help.html#payroll) go to the new guide pages */(function(){var m={start:'start',central:'central',accounting:'accounting-basics',payroll:'payroll',services:'services',desk:'documents',pdf:'pdf'},h=location.hash.slice(1);if(m[h])location.replace('${up}help/'+m[h]+'.html')})()</script>`;
    },
  });

  G0.forEach((g0, gi) => {
    page({
      path: `help/${g0.id}.html`, icon: markOf(g0.id) || (g0.id === 'start' || g0.id === 'online' ? 'help-centre' : g0.id), title: `${gName(g0)} help — Riyeser Help Centre`, active: 'help', jsonld: [crumbs([['Home', ''], ['Help Centre', 'help.html'], [`${gName(g0)} help`, `help/${g0.id}.html`]])],
      description: `${gName(g0)} help: ${g0.intro}`,
      body: (up) => {
        const G = guides(up); const g = G[gi]; const prev = G[gi - 1]; const next = G[gi + 1];
        const p = PROGRAMS.find((x) => x.id === g.id);
        return `
<div class="c hpage">
  <aside class="hside"><h4>Guides</h4>${G.map((o) => `<a href="${up}help/${o.id}.html"${o.id === g.id ? ' class="on"' : ''}>${gIcon(o, up)}${esc(gName(o))}</a>`).join('')}
    <div class="toc"><h4 style="margin-top:6px">On this page</h4>${g.groups.map((grp, i) => `<a href="#s${i + 1}">${esc(grp.title)}</a>`).join('')}</div></aside>
  <div>
    <div class="crumbs"><a href="${up}help.html">Help Centre</a> › ${esc(gName(g))}</div>
    <div class="hhead"><div class="icon i-${g.app}">${gIcon(g, up)}</div><div><h1>${esc(gName(g))}</h1><p>${esc(g.intro)}</p>
      <div class="row">${p && p.file ? `<a class="btn p sm" href="${dl(p, up)}">${DL} Download</a><a class="btn s sm" href="${up}programs/${p.id}.html">About ${esc(p.short === 'Central' ? 'Central' : p.short)}</a>` : g.id === 'link' ? `<a class="btn p sm" href="/link/">Open Riyeser Link Chat</a>`: g.id === 'services' ? `<a class="btn s sm" href="${SERVICES_APP}/help.html">${BOOK} Full As Built guide</a>` : `<a class="btn p sm" href="${up}downloads.html">${DL} Downloads</a>`}</div></div></div>
    <p style="margin:-6px 0 18px">${FACTS[g.id] && FACTS[g.id].version ? `<span class="muted">Written for version ${esc(FACTS[g.id].version)}</span> · ` : ''}<a class="more" href="${up}manuals/${g.id}.html">📘 ${esc(gName(g))} user manual (print or PDF)</a> · <a class="more" href="${up}help/fix.html">🛠 Help me fix a problem</a></p>
    ${searchBox(`Search the ${gName(g)} guide`)}
    ${g.groups.map((grp, i) => `<div class="hgroup" id="s${i + 1}"><h2><span class="num">${i + 1}</span>${esc(grp.title)}</h2><div class="faq">${grp.items.map(([id, q, a], j) => `<details id="${id}"${i === 0 && j === 0 ? ' open' : ''}><summary>${q}</summary>${a}</details>`).join('')}</div></div>`).join('')}
    <p class="hnone" id="hnone">Nothing in this guide matches that. Try the <a class="more" href="${up}help.html">Help Centre</a> search, or email <a class="more" href="mailto:${EMAIL}">${EMAIL}</a>.</p>
    <div class="hnext">${prev ? `<a class="btn s" href="${up}help/${prev.id}.html">← ${esc(gName(prev))}</a>` : '<span></span>'}${next ? `<a class="btn s" href="${up}help/${next.id}.html">${esc(gName(next))} ${ARR}</a>` : ''}</div>
    <div style="margin-top:36px">${contact(up)}</div>
  </div>
</div>
<script>(function(){function openHash(){var h=location.hash.slice(1),d=h&&document.getElementById(h);if(d&&d.tagName==='DETAILS'){d.open=true}}openHash();addEventListener('hashchange',openHash);
var box=document.getElementById('hq');box.addEventListener('input',function(){var t=box.value.trim().toLowerCase(),any=false;
document.querySelectorAll('.hgroup').forEach(function(sec){var shown=0;sec.querySelectorAll('details').forEach(function(d){var hit=!t||d.textContent.toLowerCase().indexOf(t)>=0;d.style.display=hit?'':'none';if(t&&hit)d.open=true;if(hit)shown++});sec.style.display=shown?'':'none';if(shown)any=true});
document.getElementById('hnone').style.display=any?'none':'block'})})()</script>`;
      },
    });
  });

  // Help me fix a problem: the guided troubleshooter (steps in content/troubleshoot.mjs).
  {
    const T0 = troubleshoot({ up: '', EMAIL });
    page({
      path: 'help/fix.html', icon: 'help-centre', title: 'Help Me Fix a Problem: Step-by-Step Fixes — Riyeser', active: 'help',
      jsonld: [crumbs([['Home', ''], ['Help Centre', 'help.html'], ['Help me fix a problem', 'help/fix.html']]),
        { '@type': 'FAQPage', mainEntity: T0.flatMap((a) => a.problems.map((p) => ({ '@type': 'Question', name: p.q, acceptedAnswer: { '@type': 'Answer', text: plain(p.steps) } }))) }],
      description: 'Something not working in Riyeser? Pick what it is (installing, passwords, printers, the till, payroll, scanning, Link Chat) and follow the steps.',
      body: (up) => {
        const T = troubleshoot({ up, EMAIL });
        const mail = (a, p) => `mailto:${EMAIL}?subject=${encodeURIComponent(`Help me: ${p.q}`)}&body=${encodeURIComponent(`Hi Riyeser,\n\nI tried the steps for "${p.q}" (${a.title}) but I'm still stuck.\n\nWhat I see:\n\nProgram and version (Riyeser Central shows them):\n\nThanks`)}`;
        return `
<div class="c" style="max-width:1000px;padding-top:34px">
  <div class="crumbs"><a href="${up}help.html">Help Centre</a> › Help me fix a problem</div>
  <h1 class="h2" style="font-size:40px;margin-top:8px">Help me fix a problem</h1>
  <p class="lead" style="margin-top:10px">Pick what it's about, then the problem. Follow the steps, and tell us if it's still not right: we'll take it from there.</p>
  <h2 class="sr-only">What is it about?</h2>
  <div class="hcats" id="fxareas" style="margin-top:22px">${T.map((a) => `<a class="hcat" href="#${a.id}" data-area="${a.id}"><div><div class="icon" style="width:48px;height:48px;margin-bottom:12px">${appImg(a.app, up)}</div><h3>${esc(a.title)}</h3><p>${a.problems.length} common problems</p></div></a>`).join('')}</div>
  ${T.map((a, ai) => `<div class="hgroup fxarea" id="${a.id}"><h2><span class="num">${ai + 1}</span>${esc(a.title)}</h2><div class="faq">${a.problems.map((p) => `<details id="${a.id}-${p.id}"><summary>${esc(p.q)}</summary>${p.steps}
    <p class="muted" style="margin-top:10px">More: ${p.more.map(([l, href]) => `<a class="more" href="${href}">${esc(l)}</a>`).join(' · ')}</p>
    <div class="fxask" hidden><b>Did this fix it?</b> <button class="btn s sm" type="button" data-fx="yes">Yes, it's working</button> <button class="btn s sm" type="button" data-fx="no">No, still stuck</button></div>
    <p class="fxyes" hidden>🎉 Great, glad it's sorted.</p>
    <p class="fxno"><a class="more" href="${mail(a, p)}">Still stuck? Email us about this problem ${ARR}</a> Tell us what you see (a screenshot helps). Please don't send passwords, bank details or staff pay information.</p>
  </details>`).join('')}</div></div>`).join('')}
  <div style="margin-top:36px">${contact(up)}</div>
</div>
<script>(function(){document.querySelectorAll('.fxask').forEach(function(x){x.hidden=false});document.querySelectorAll('.fxno').forEach(function(x){x.hidden=true});
document.addEventListener('click',function(e){var b=e.target.closest('[data-fx]');if(!b)return;var d=b.closest('details');d.querySelector('.fxask').hidden=true;
if(b.getAttribute('data-fx')==='yes'){d.querySelector('.fxyes').hidden=false}else{d.querySelector('.fxno').hidden=false}});
function openHash(){var h=location.hash.slice(1),el=h&&document.getElementById(h);if(el&&el.tagName==='DETAILS')el.open=true}openHash();addEventListener('hashchange',openHash)})()</script>`;
      },
    });
  }

  // User manuals: every guide as one printable page (manuals/<id>.html) with a cover and contents. build-combined.mjs
  // turns each into manuals/riyeser-<id>-manual.pdf when a Chrome or Edge browser is available (it is on GitHub's
  // publish runner) and then shows the PDF button. Same text as the Help Centre, so they never disagree.
  {
    const updated = new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' });
    mkdirSync(join(OUT, 'manuals'), { recursive: true });
    for (const g of guides('../')) {
      const up = '../';
      const name = gName(g);
      const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(name)} user manual — Riyeser</title><meta name="robots" content="noindex"><link rel="canonical" href="${SITE}/help/${g.id}.html">
<link rel="icon" href="${up}assets/favicon.svg">
<style>
:root{--blue:#1d4ed8;--ink:#0f172a;--muted:#475569;--line:#e2e8f0}
*{box-sizing:border-box}body{margin:0;font:15px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:var(--ink);background:#f8fafc}
.wrap{max-width:820px;margin:0 auto;padding:28px 22px 60px;background:#fff}
.bar{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin-bottom:18px}
.bar a,.bar button{font:inherit;border:1px solid var(--line);background:#fff;border-radius:10px;padding:8px 14px;color:var(--ink);text-decoration:none;cursor:pointer}
.bar .p{background:var(--blue);border-color:var(--blue);color:#fff}
.cover{padding:60px 0 40px;border-bottom:3px solid var(--blue);margin-bottom:28px}
.cover img.logo{height:44px}.cover .app{display:flex;gap:16px;align-items:center;margin-top:46px}.cover .app img{width:72px;height:72px;border-radius:16px}
.cover h1{font-size:38px;line-height:1.15;margin:0}.cover p{color:var(--muted);margin:6px 0 0}
.toc ol{padding-left:20px}.toc a{color:var(--ink);display:inline-block;min-height:24px;padding:3px 0}
h2{font-size:24px;margin:34px 0 8px;padding-top:6px;border-top:1px solid var(--line)}h3{font-size:17px;margin:22px 0 4px}
.tip,.warn{background:#eff6ff;border-left:4px solid var(--blue);padding:8px 12px;border-radius:6px}.warn{background:#fff7ed;border-color:#ea580c}
code{background:#f1f5f9;padding:1px 5px;border-radius:4px}a{color:var(--blue)}img{max-width:100%}
.foot{margin-top:40px;color:var(--muted);font-size:13px;border-top:1px solid var(--line);padding-top:14px}
.wrap{overflow-wrap:anywhere}code{overflow-wrap:anywhere;word-break:break-word}.cover .app>div{min-width:0}
@media(max-width:480px){.wrap{padding:20px 16px 48px}.cover{padding:36px 0 28px}.cover .app{margin-top:28px;gap:12px}.cover .app img{width:56px;height:56px}.cover h1{font-size:28px}h2{font-size:21px}}
@media print{body{background:#fff}.wrap{padding:0;max-width:none}.bar{display:none}.cover{page-break-after:always;min-height:85vh}.toc{page-break-after:always}
h2{page-break-before:always;border-top:0}h3{page-break-after:avoid}a{color:var(--ink);text-decoration:none}@page{margin:18mm 16mm}}
</style></head><body><div class="wrap">
<div class="bar"><a href="${up}help/${g.id}.html">← ${esc(name)} help</a><span><span id="pdfslot"></span> <button class="p" type="button" id="printme">Print</button></span></div>
<div class="cover"><img class="logo" src="${up}assets/logo-wordmark.svg" alt="Riyeser">
<div class="app">${g.app ? `<img src="${up}assets/apps/${g.app}.png" alt="">` : ''}<div><h1>${esc(name)}</h1><p>User manual</p></div></div>
<p style="margin-top:28px">${esc(g.intro)}</p><p>${FACTS[g.id] && FACTS[g.id].version ? `Written for ${esc(name.startsWith('Riyeser') ? name : `Riyeser ${name}`)} ${esc(FACTS[g.id].version)} · ` : ''}Updated ${updated} · The latest version is always at riyeser.com/help/${g.id}.html</p></div>
<div class="toc"><h2 style="border:0;margin-top:0">Contents</h2><ol>${g.groups.map((grp, i) => `<li><a href="#s${i + 1}">${esc(grp.title)}</a></li>`).join('')}</ol></div>
${g.groups.map((grp, i) => `<h2 id="s${i + 1}">${i + 1}. ${esc(grp.title)}</h2>${grp.items.map(([id, q, a]) => `<h3 id="${id}">${q}</h3>${a}`).join('')}`).join('\n')}
<div class="foot">Need help? Email ${EMAIL} · riyeser.com/help · Riyeser: Your Business. Your Software.</div>
</div><script>document.getElementById('printme').onclick=function(){print()}</script></body></html>`;
      writeFileSync(join(OUT, 'manuals', `${g.id}.html`), withCsp(html));
    }
  }
}

// ---------- developers: online connections (the API, webhooks and the booking widget), from developers.mjs ----------
const API_BASE = `${SUPABASE_ORIGIN || 'https://goaugynxeatzqzifpoes.supabase.co'}/functions/v1/api`;
for (const d of developerPages({ API: API_BASE, EMAIL, WIDGET_JS: `${SITE}/widget/book.js` })) page({ ...d, active: 'developers', body: () => d.body,
  jsonld: [crumbs([['Home', ''], ['Developers', 'developers/index.html'], ...(d.path === 'developers/index.html' ? [] : [[d.title.split(' — ')[0], d.path]])])] });
// The booking widget (riyeser.com/widget/book.js): websites load it from here; it calls the API above.
mkdirSync(join(OUT, 'widget'), { recursive: true });
writeFileSync(join(OUT, 'widget', 'book.js'), readFileSync(join(ROOT, 'widget', 'book.js'), 'utf8').replace("'__RIYESER_API__'", JSON.stringify(API_BASE)));

// ---------- the hosted booking page: riyeser.com/book/<address> (website/book) ----------
// riyeser.com is static (GitHub Pages behind Cloudflare), so there's no page per business: /book/index.html reads
// the address from the URL. A clean riyeser.com/book/harbour-hair isn't a file, so the host answers it with 404.html,
// which is the same page (it shows "That page isn't here" for any other missing address). /book/?b=harbour-hair works
// on any host too. The page talks only to the API (connect-src) and shows only the business's logo (img-src data:).
mkdirSync(join(OUT, 'book'), { recursive: true });
// …and Riyeser Bookings' own engine: the REST API with the public (publishable) key from team/config.js
const PUB_KEY = (() => { try { return (/supabaseKey:\s*"([^"]+)"/.exec(readFileSync(join(ROOT, 'team', 'config.js'), 'utf8')) || [])[1] || ''; } catch { return ''; } })();
const bookJs = readFileSync(join(ROOT, 'book', 'book.js'), 'utf8').replace("'__RIYESER_API__'", JSON.stringify(API_BASE))
  .replace("'__RIYESER_REST__'", JSON.stringify(SUPABASE_ORIGIN ? `${SUPABASE_ORIGIN}/rest/v1` : '__RIYESER_REST__')).replace("'__RIYESER_ANON__'", JSON.stringify(PUB_KEY || '__RIYESER_ANON__'));
const bookCss = readFileSync(join(ROOT, 'book', 'book.css'), 'utf8');
writeFileSync(join(OUT, 'book', 'book.js'), bookJs);
writeFileSync(join(OUT, 'book', 'book.css'), bookCss);
const stamp8 = (t) => createHash('sha256').update(t).digest('hex').slice(0, 8);
const bookShell = (title) => withCsp(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>${title}</title>
<meta name="description" content="Book online with a Riyeser business: choose a service and an available appointment time.">
<meta property="og:title" content="Book online">
<meta property="og:description" content="Choose a service and an available appointment time. No account needed.">
${iconLinks(BASE)}
<link rel="stylesheet" href="${BASE}assets/tokens.css"><link rel="stylesheet" href="${BASE}book/book.css?v=${stamp8(bookCss)}">
</head>
<body data-base="${BASE}">
<div class="wrap" id="app"><p class="foot">Loading…</p></div>
<div id="live" class="sr" aria-live="polite"></div>
<script src="${BASE}book/book.js?v=${stamp8(bookJs)}" defer></script>
</body>
</html>
`);
writeFileSync(join(OUT, 'book', 'index.html'), bookShell('Book online · Riyeser'));

// ---------- the public status page: riyeser.com/status/ (website/status; P3-011) ----------
// Reads public_status() with the public key: only incidents Riyeser HQ marked public, their public title and updates.
mkdirSync(join(OUT, 'status'), { recursive: true });
const statusJs = readFileSync(join(ROOT, 'status', 'status.js'), 'utf8')
  .replace("'__RIYESER_REST__'", JSON.stringify(SUPABASE_ORIGIN ? `${SUPABASE_ORIGIN}/rest/v1` : '__RIYESER_REST__')).replace("'__RIYESER_ANON__'", JSON.stringify(PUB_KEY || '__RIYESER_ANON__'));
const statusCss = readFileSync(join(ROOT, 'status', 'status.css'), 'utf8');
writeFileSync(join(OUT, 'status', 'status.js'), statusJs);
writeFileSync(join(OUT, 'status', 'status.css'), statusCss);
writeFileSync(join(OUT, 'status', 'index.html'), withCsp(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="no-referrer">
<title>Service status · Riyeser</title>
<meta name="description" content="Whether Riyeser's online services are working, and updates when something goes wrong.">
${iconLinks(BASE)}
<link rel="stylesheet" href="${BASE}status/status.css?v=${stamp8(statusCss)}">
</head>
<body>
<main class="wrap" id="app"><p class="muted">Checking…</p></main>
<script src="${BASE}status/status.js?v=${stamp8(statusJs)}" defer></script>
</body>
</html>
`));

// ---------- the signing page: riyeser.com/sign/?t=<link> (website/sign) ----------
// For people asked to sign a PDF from Riyeser PDF Plus ("Ask someone to sign"). Their emailed link is the key; the page talks
// only to Riyeser's "sign" Edge Function (connect-src), draws the PDF with pdf.js (the same copy As Built uses) and
// keeps nothing in the browser. Not for search engines: noindex here and Disallow: /sign/ in robots.txt.
mkdirSync(join(OUT, 'sign', 'vendor'), { recursive: true });
const SIGN_API = `${SUPABASE_ORIGIN || 'https://goaugynxeatzqzifpoes.supabase.co'}/functions/v1/sign`;
const signJs = readFileSync(join(ROOT, 'sign', 'sign.js'), 'utf8').replace("'__RIYESER_SIGN__'", JSON.stringify(SIGN_API));
const signCss = readFileSync(join(ROOT, 'sign', 'sign.css'), 'utf8');
writeFileSync(join(OUT, 'sign', 'sign.js'), signJs);
writeFileSync(join(OUT, 'sign', 'sign.css'), signCss);
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) cpSync(join(ROOT, 'services', 'vendor', f), join(OUT, 'sign', 'vendor', f));
writeFileSync(join(OUT, 'sign', 'index.html'), withCsp(`<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex, nofollow">
<title>Sign a document · Riyeser</title>
<meta name="description" content="Read and sign a document someone sent you with Riyeser PDF Plus: an electronic signature with an audit trail.">
${iconLinks(BASE)}
<link rel="stylesheet" href="${BASE}assets/tokens.css"><link rel="stylesheet" href="${BASE}sign/sign.css?v=${stamp8(signCss)}">
</head>
<body>
<a class="skip" href="#main">Skip to the document</a>
<header class="top"><a class="brand" href="${BASE}"><picture><source srcset="${BASE}assets/logo-wordmark-light.svg" media="(prefers-color-scheme: dark)"><img src="${BASE}assets/logo-wordmark.svg" alt="Riyeser" width="96" height="30"></picture></a><span class="tagline">Electronic signature with an audit trail</span></header>
<div class="wrap" id="app"><main id="main" class="loading" tabindex="-1">Loading…</main></div>
<footer class="foot">Powered by <a href="${BASE}">Riyeser</a> · sent with Riyeser PDF Plus<span id="live" class="sr" aria-live="polite"></span></footer>
<script type="module" src="${BASE}sign/sign.js?v=${stamp8(signJs)}"></script>
</body>
</html>
`));

// ---------- old riyeser.com addresses keep working ----------
const redirect = (path, to, label) => { const f = join(OUT, path); mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, `<!doctype html><meta charset="utf-8"><title>${label} — Riyeser</title><meta http-equiv="refresh" content="0; url=${to}"><link rel="canonical" href="${to}"><p>Moved to <a href="${to}">${label}</a>.</p>`); };
redirect('faq.html', ASBUILT ? `${BASE}programs/services.html#faq` : `${BASE}help.html`, ASBUILT ? 'As Built questions and answers' : 'Riyeser Help Centre');
redirect('support.html', `${BASE}help.html`, 'Riyeser Help Centre');
redirect('programs.html', `${BASE}products.html`, 'All Riyeser products');
// Riyeser Link Office is off the website while it's redesigned (owner, 3 Dec 2026): its old pages go to Riyeser Link Chat.
redirect('programs/link-office.html', `${BASE}programs/link.html`, 'Riyeser Link Chat');
redirect('help/link-office.html', `${BASE}help/link.html`, 'Riyeser Link Chat help');
// Renamed programs: their old pages forward to the new ones (keeping any #section).
const redirectKeep = (path, to, label) => { const f = join(OUT, path); mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, `<!doctype html><meta charset="utf-8"><title>${label} — Riyeser</title><meta http-equiv="refresh" content="0; url=${to}"><link rel="canonical" href="${SITE}/${to.replace(/^(\.\.\/)+/, '')}"><script>location.replace(${JSON.stringify(to)}+location.search+location.hash)</script><p>Moved to <a href="${to}">${label}</a>.</p>`); };
redirectKeep('programs/team.html', '../programs/link.html', 'Riyeser Link Chat');
redirectKeep('help/team.html', '../help/link.html', 'Riyeser Link Chat help');
// Riyeser Desk Assistant is called Riyeser Documents now (older Centrals still open programs/desk-assistant.html).
redirectKeep('programs/desk-assistant.html', '../programs/documents.html', 'Riyeser Documents');
redirectKeep('help/desk-assistant.html', '../help/documents.html', 'Riyeser Documents help');

// ---------- extras ----------
// Riyeser Free Tools (website/tools): ten-tool directory at /tools/, browser-only (no server, nothing uploaded).
// It is a finished static folder exported from the Free Tools project (scripts/export-static.mjs) and is copied as is
// after the minify step below, because it uses ES modules and Web Workers and already carries its own CSP per page.
const TOOL_PAGES = ['tools/', ...['qr', 'pdf', 'convert', 'calc', 'notes', 'tasks', 'scan', 'templates', 'image'].flatMap((t) => [`tools/${t}/`, `tools/${t}/help/`]), 'tools/help/', 'tools/privacy/', 'tools/terms/', 'tools/accessibility/'];
cpSync(join(ROOT, 'assets'), join(OUT, 'assets'), { recursive: true });
const SUBFOLDER = BASE !== '/';
// Browsers and Google also ask for /favicon.ico at the top of the site.
if (!SUBFOLDER) cpSync(join(ROOT, 'assets', 'favicon.ico'), join(OUT, 'favicon.ico'));
if (!SUBFOLDER) writeFileSync(join(OUT, 'CNAME'), 'riyeser.com\n');
// Riyeser HQ (staff only), the old /team/ copy of Riyeser Link Chat and the signing page (/sign/) stay out of search engines. The Link app (/link/), the
// download hand-off pages and the booking page shell carry a noindex tag instead, so crawlers can still read it.
if (!SUBFOLDER) writeFileSync(join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /hq/\nDisallow: /team/\nDisallow: /sign/\nSitemap: ${SITE}/sitemap.xml\n`);
const urls = ['', 'products.html', 'pro/', 'business/', ...PRODUCTS.filter((p) => p.status === 'dev' || p.pt).map((p) => `products/${p.id}.html`), 'industries.html', 'guides/', ...GUIDES.map((g) => `guides/${g.id}.html`), 'downloads.html', 'pricing.html', 'features.html', 'trust.html', 'hardware.html', 'countries.html', 'releases.html', 'help.html', 'terms.html', ...INDUSTRIES.map((i) => `industries/${i.id}.html`), ...PROGRAMS.map((p) => `programs/${p.id}.html`), 'help/fix.html', ...guidesFor({ EMAIL, SERVICES_APP, up: '' }).map((g) => `help/${g.id}.html`), ...DEV_PAGES.map(([p]) => (p === 'index' ? 'developers/' : `developers/${p}.html`)), ...(SUBFOLDER ? [] : TOOL_PAGES)];
const LASTMOD = new Date().toISOString().slice(0, 10);
writeFileSync(join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${SITE}/${u}</loc><lastmod>${LASTMOD}</lastmod></url>`).join('\n')}\n</urlset>\n`);
// Missing pages: the booking page's shell, which shows a business's booking page for /book/<address> and "That page
// isn't here" for anything else (see the booking page above).
writeFileSync(join(OUT, '404.html'), bookShell('Riyeser'));

// versions.json: the program versions in the newest release, published by the site itself so pages (Release notes,
// the download buttons) can read it without calling api.github.com. The release workflow also writes releases.json
// (a short list of recent releases) next to it; pages fall back to api.github.com only if these are missing.
// See docs/GOING-PRIVATE.md and publish-release.yml.
writeFileSync(join(OUT, 'versions.json'), JSON.stringify({
  release: CHECKED.release,
  checked: CHECKED.date,
  programs: Object.fromEntries(PROGRAMS.filter((p) => FACTS[p.id]).map((p) => [p.id, FACTS[p.id].version])),
}, null, 2) + '\n');

// Phase 4: the public product list HQ reads (Products → Website listing): ids, names, collections, status and the logo.
// The same facts are on every page already (the search box's list); nothing private.
writeFileSync(join(OUT, 'assets', 'catalogue.json'), JSON.stringify({ schema: 1, built_at: new Date().toISOString(),
  products: PRODUCTS.map((p) => ({ id: p.id, name: p.name, collection: p.collection, status: p.status, logo: `assets/apps/${p.logo}.png`, hidden: !!p.hidden })) }));

// Finalize: write each page minified, with its CSP computed from the minified inline scripts, then minify the
// served scripts, styles and the directly-written pages (book, widget, assets). BUILT output only; source stays as is.
const PAGE_PATHS = new Set();
for (const [file, html] of PAGES) { writeFileSync(file, withCsp(await minifyHtml(html))); PAGE_PATHS.add(file); }
await minifyDir(OUT, PAGE_PATHS);
if (!SUBFOLDER) cpSync(join(ROOT, 'tools'), join(OUT, 'tools'), { recursive: true, filter: (src) => src !== join(ROOT, 'tools', 'index.html') }); // tools/index.html is the Free Tools page
// Phase 4: each Free Tool's pages get that tool's tab icon; the Free Tools help and policy pages get the Free Tools icon.
// (The tools are written by hand, so the icon links are added here rather than in every source file.)
if (!SUBFOLDER) {
  const toolHtml = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? toolHtml(join(dir, e.name)) : e.name.endsWith('.html') ? [join(dir, e.name)] : []);
  for (const f of toolHtml(join(OUT, 'tools'))) {
    const rel = f.slice(join(OUT, 'tools').length + 1).split(/[\\/]/); if (rel.length === 1) continue;   // tools/index.html: done by page()
    const html = readFileSync(f, 'utf8'); if (/<link rel="icon"/.test(html)) continue;
    const mark = TAB_ICONS.has(`tool-${rel[0]}`) ? `tool-${rel[0]}` : 'col-free-tools';
    writeFileSync(f, html.replace(/<\/title>/i, `</title>\n${iconLinks('/', mark)}`));
  }
  // SEO: the hand-written Free Tools pages get a canonical address, social-share tags and, on each tool's main page,
  // WebApplication structured data. JSON-LD is data, not script, so the pages' CSP (script-src 'self') is unaffected.
  // Each tool's own name ("Riyeser QR") from the tools registry, for structured data and breadcrumbs (page titles are SEO titles).
  const TOOL_NAME = Object.fromEntries([...readFileSync(join(ROOT, 'tools', 'assets', 'js', 'tools-registry.js'), 'utf8')
    .matchAll(/slug: '([a-z-]+)', name: '([^']+)'/g)].map((m) => [m[1], m[2]]));
  const POLICY_NAME = { privacy: 'Privacy notice', terms: 'Terms of use', accessibility: 'Accessibility', help: 'Help' };
  for (const f of toolHtml(join(OUT, 'tools'))) {
    const rel = f.slice(join(OUT, 'tools').length + 1).split(/[\\/]/); if (rel.length === 1) continue;
    const html = readFileSync(f, 'utf8'); if (/<link rel="canonical"/.test(html)) continue;
    const url = `${SITE}/tools/${rel.join('/').replace(/index\.html$/, '')}`;
    const title = (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || 'Riyeser Free Tools';
    const desc = (html.match(/<meta name="description" content="([^"]*)"/i) || [])[1] || '';
    const app = rel.length === 2 && rel[1] === 'index.html' && !['privacy', 'terms', 'accessibility', 'help'].includes(rel[0]);
    const toolName = TOOL_NAME[rel[0]] || POLICY_NAME[rel[0]] || title.split(/ [—|] /)[0];
    // Breadcrumbs on every Free Tools page (Home › Free Tools › tool › Help) so search results show where the page sits.
    const trail = [['Home', ''], ['Free Tools', 'tools/'], [toolName, `tools/${rel[0]}/`], ...(rel.length === 3 && rel[1] === 'help' ? [['Help', `tools/${rel[0]}/help/`]] : [])];
    const crumbLd = `\n<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...crumbs(trail) }).replace(/</g, '\\u003c')}</script>`;
    const ld = (app ? `\n<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebApplication',
      name: toolName, url, description: desc.replace(/&quot;/g, '"').replace(/&amp;/g, '&'), applicationCategory: 'BusinessApplication', operatingSystem: 'Any (web browser)',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, publisher: { '@type': 'Organization', name: 'Riyeser', url: 'https://riyeser.com/' } }).replace(/</g, '\\u003c')}</script>` : '') + crumbLd;
    const tags = `<link rel="canonical" href="${url}">\n<meta property="og:type" content="website"><meta property="og:site_name" content="Riyeser"><meta property="og:title" content="${title}">`
      + `<meta property="og:description" content="${desc}"><meta property="og:url" content="${url}"><meta property="og:image" content="${SITE}/assets/central-home.webp">`
      + `<meta name="twitter:card" content="summary_large_image">${ld}`;
    writeFileSync(f, html.replace(/<\/head>/i, `${tags}\n</head>`));
  }
}
console.log('Built', urls.length, 'pages into', OUT);
