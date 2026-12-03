import { readFileSync } from 'node:fs';
// The Riyeser product catalogue: every product on the website, in three collections. The header menus, search,
// filters, home page, collection pages, product pages and the sitemap all read this list, so counts are never typed.
//   status: 'live' | 'dev' (in development: an information page only, no trial, no price)
//   href:   where the card goes (a live tool opens on its own page; a program its details page)
//   logo:   assets/apps/<logo>.png    photo: assets/photos/<photo> (optional)
// Display names have no "Riyeser" or "r." prefix; ids and addresses stay as they are.
import { COLLECTION_PRICE, COLLECTION_LIST, PRICE, usd } from './prices.mjs';   // prices from HQ's published list (FIX-02, FIX-11)

export const COLLECTIONS = [
  { id: 'free', name: 'Free Tools', short: 'Free', href: 'tools/', color: 'free', icon: 'gift', mark: 'col-free-tools',
    tagline: 'Everyday essentials. Always free.', blurb: 'Everyday essentials for work, study and personal use.',
    hero: 'Quick tools that open in your browser, on any device. No account and nothing to pay.' },
  { id: 'pro', name: 'Pro Tools', short: 'Pro', href: 'pro/', color: 'pro', icon: 'bolt', mark: 'col-pro-tools',
    tagline: 'Professional tools. Powerful results.', blurb: 'Professional applications for specialised work and industries.',
    hero: 'Focused programs for invoicing, simple books, PDFs, documents, estimating and specialist work. ' + usd(COLLECTION_PRICE.pro) + ' a month for all Pro Tools programs (founding price, then ' + usd(COLLECTION_LIST.pro) + '), ' + PRICE.users_included + ' users included.' },
  { id: 'business', name: 'Business Suite', short: 'Business', href: 'business/', color: 'business', icon: 'stack', mark: 'col-business-tools',
    tagline: 'Everything your business needs to operate.', blurb: 'Complete business management software for growing organisations.',
    hero: 'Accounting, payroll, point of sale, bookings and team communications that share one company file. ' + usd(COLLECTION_PRICE.business) + ' a month for all Business Suite programs (founding price, then ' + usd(COLLECTION_LIST.business) + '), ' + PRICE.users_included + ' users included.' },
];

const tool = (id, name, summary, tasks, photo = null) => ({ id, name, collection: 'free', status: 'live', summary, tasks, logo: `tool-${id}`, href: `/tools/${id}/`, newTab: true, photo, price: 'free' });
const prog = (id, name, collection, summary, tasks, extra = {}) => ({ id, name, collection, status: 'live', summary, tasks, logo: id, href: `programs/${id}.html`, ...extra });
// The 10 Pro Tools Windows programs: released (live), with their own page at products/<id>.html and an installer in the
// riyeser-downloads release PRO_TOOLS_RELEASE (a "pro-tools-…" release, never marked latest).
export const PRO_TOOLS_RELEASE = { tag: 'pro-tools-2026.12.01-1', version: '1.0.0' };
const ptool = (id, name, summary, tasks, extra = {}) => ({ id, name, collection: 'pro', status: 'live', pt: true, summary, tasks, logo: id, href: `products/${id}.html`,
  file: `Riyeser${name}-Setup-${PRO_TOOLS_RELEASE.version}.exe`, ...extra });
const dev = (id, name, collection, summary, tasks, extra = {}) => ({ id, name, collection, status: 'dev', summary, tasks, logo: id, href: `products/${id}.html`, ...extra });

export const PRODUCTS = [
  // ---- Free Tools (browser tools at riyeser.com/tools/<id>/) ----
  tool('qr', 'QR', 'Create QR codes for menus, Wi-Fi, websites and contacts.', 'qr code menu wifi website business card contact', 'hero-cafe-till-900.webp'),
  // The free PDF viewer (/tools/pdf/). Its id isn't "pdf": that is PDF Plus, the Windows program (programs/pdf.html).
  { ...tool('pdf-viewer', 'PDF', 'Open, read, search and print PDFs. Free, nothing uploaded.', 'pdf viewer reader open read view print search free'), href: '/tools/pdf/', logo: 'tool-pdf' },
  tool('convert', 'Convert', 'Convert files: PDF to Word, Word to PDF, photos and spreadsheets.', 'convert pdf word docx csv excel xlsx jpg heic png image file', 'team-workshop.webp'),
  tool('calc', 'Calc', 'Sales tax, margin, markup, discount and loan calculators.', 'calculator gst vat sales tax margin markup discount loan percentage'),
  tool('notes', 'Notes', 'Notes, meeting minutes and checklists that save as you type.', 'notes notebook minutes checklist'),
  tool('tasks', 'Tasks', 'To-dos with due dates, priorities and repeating tasks.', 'tasks to-do todo list due dates reminders repeat'),
  tool('scan', 'Scan', 'Scan paper with your camera and save a PDF.', 'scan scanner camera document pdf receipt'),
  tool('templates', 'Templates', 'Business letters, office forms and safety templates.', 'templates letter form safety minutes word pdf'),
  tool('image', 'Image', 'Resize, crop, rotate and compress photos.', 'image photo resize crop compress rotate jpg png webp'),
  { ...tool('transfer', 'Transfer', 'Send large files with a password-protected link.', 'share send large files transfer link'), status: 'dev', href: 'products/transfer.html', newTab: false },
  { ...tool('forms', 'Forms', 'Build surveys, feedback and registration forms.', 'forms survey feedback registration questionnaire'), status: 'dev', href: 'products/forms.html', newTab: false },

  // ---- Pro Tools (US$10 a month each) ----
  prog('invoices', 'Invoices', 'pro', 'Quotes, invoices and getting paid, on your PC.', 'invoice quote bill customer payment statement who owes', { mod: 'invoices', shot: 'invoices-list' }),
  prog('accounting-basics', 'Accounting Basics', 'pro', 'Invoices, stock, bills, expense claims and the main reports.', 'accounting books stock inventory bills expenses gst reports profit', { mod: 'basic', shot: 'basics-dash' }),
  prog('pdf', 'PDF Plus', 'pro', 'Open, fill in, sign, edit and combine PDFs.', 'pdf edit sign fill form combine split redact convert word excel', { mod: 'pdf', shot: 'pdf-tools' }),
  prog('documents', 'Documents', 'pro', 'Scan, file and find every office document.', 'documents files scan folders search ocr', { mod: 'documents', shot: 'documents-inbox' }),
  prog('estimate', 'Estimate', 'pro', 'Measure on a plan, a photo or the map, then quote.', 'estimate measure quote construction plan roofing fencing trades', { mod: 'estimate', photo: 'team-site-plans.webp' }),
  ptool('inspect', 'Inspect', 'Inspections and safety checklists, on site or on a phone.', 'inspection safety checklist site audit', { photo: 'team-site-laptop.webp' }),
  ptool('assets', 'Assets', 'Asset register, QR labels and service schedules.', 'assets equipment register servicing maintenance tracking', { photo: 'team-warehouse.webp' }),
  ptool('sign', 'Sign', 'Send documents for signature and know who has signed.', 'sign signature esign document agreement'),
  ptool('vault', 'Vault', 'Business files with versions, access by role and secure links.', 'vault files documents versions share link records certificates'),
  ptool('reports', 'Reports', 'Photographic PDF reports from templates, data and photos.', 'reports pdf photo report template inspection client report'),
  ptool('fleet', 'Fleet', 'Vehicles, drivers, trips, fuel, servicing and renewals.', 'fleet vehicles cars trucks servicing registration drivers'),
  ptool('compliance', 'Compliance', 'Licences, certificates and evidence, with renewal reminders.', 'compliance licence certificate renewal expiry'),
  ptool('desk', 'Desk', 'Customer emails as tickets in one shared inbox.', 'desk helpdesk support requests tickets'),
  ptool('draw', 'Draw', 'Mark up plans to scale with routes, symbols and layers.', 'draw plans drawing layout markup installer'),
  ptool('automate', 'Automate', 'Workflows that run office jobs by themselves.', 'automate automation workflow rules schedule folder email'),

  // ---- Business Suite (US$20 a month each; Central is free) ----
  prog('accounting', 'Accounting', 'business', 'Complete business accounting: bank reconciliation, BAS/GST, jobs and budgets.', 'accounting books bank reconciliation bas gst vat journal budget balance sheet', { mod: 'plus', photo: 'team-office.webp', shot: 'plus-dash' }),
  prog('payroll', 'Payroll', 'business', 'Rosters, time clock, timesheets, pay runs and payslips.', 'payroll pay run payslip roster timesheet time clock staff leave', { mod: 'payroll', shot: 'payroll-run' }),
  prog('pos', 'POS', 'business', 'Point of sale for shops, cafés and restaurants.', 'pos point of sale till checkout retail cafe restaurant kitchen', { mod: 'pos', photo: 'retail.webp', shot: 'pos-till' }),
  prog('bookings', 'Bookings', 'business', 'Appointments, tables and jobs, with on-site sign-off.', 'bookings appointments calendar tables jobs schedule reminders', { mod: 'bookings', photo: 'appointments-salon.webp', shot: 'bookings-week' }),
  prog('link', 'Link Chat', 'business', 'Team chat for your business.', 'link chat messages channels team communication', { mod: 'calls', shot: 'link-chat' }),
  prog('central', 'Central', 'business', 'The home screen that installs and updates every program.', 'central home dashboard install update', { price: 'free', shot: 'central-home' }),
];

// Phase 4: HQ decides which products the website lists (HQ → Products & Pricing → Website listing). fetch-prices.mjs
// saves HQ's published list as catalogue-manifest.json; a product HQ marked 'hidden' leaves the directory, menus and
// footer (its own page and download keep working for anyone with the link). No file, or an unreadable one: all listed.
export const LISTINGS = (() => { try {
  const m = JSON.parse(readFileSync(new URL('./catalogue-manifest.json', import.meta.url), 'utf8'));
  return m && m.schema === 1 && Array.isArray(m.products) ? m : { schema: 1, products: [] };
} catch { return { schema: 1, products: [] }; } })();
for (const l of LISTINGS.products) { const p = PRODUCTS.find((x) => x.id === l.id); if (p && l.listing === 'hidden') p.hidden = true; }

// The home page's "Featured applications" (the brief's five).
export const FEATURED = ['qr', 'convert', 'inspect', 'assets', 'accounting'];

/** Products in a collection, in catalogue order. */
export const inCollection = (c) => PRODUCTS.filter((p) => p.collection === c);
export const productById = (id) => PRODUCTS.find((p) => p.id === id);

// Checks: unique ids, every collection known.
{ const seen = new Set();
  for (const p of PRODUCTS) {
    if (seen.has(p.id)) throw new Error(`catalogue: duplicate id ${p.id}`);
    seen.add(p.id);
    if (!COLLECTIONS.some((c) => c.id === p.collection)) throw new Error(`catalogue: unknown collection for ${p.id}`);
  } }
