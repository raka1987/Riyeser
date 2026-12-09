// The products on riyeser.com (owner, 9 Dec 2026: "this is just the first one we have redone"). One entry per product:
// the menu, the home page's product grid, the pricing page and each product's page (products/<id>.html) are all built
// from this list. To add a product, add an entry here (and its pictures in assets/inv-style folders); to launch one,
// change its status from 'soon' to 'available' and give it a price.
//
//   status   'available' (has a page with screenshots, a price and sign-up) or 'soon' (a short "coming soon" card)
//   price    US dollars a month, per business; users = people included
//   app      where it opens online (riyeser.com/<app>/), if it has a web and phone app
//   download the Windows installer's file name in the downloads repository's latest release, if it has one
//   shots    [file in assets/, width, height, alt, heading, text]; the first is the big picture at the top
//   phone    [file, width, height, alt] for the phone picture beside it
//   accent   the product's colour on the website (its icon's colour); kicker = a short line above its name
//   highlights  4 short points for its spotlight on the home page
export const PRODUCTS = [
  {
    id: 'invoices', name: 'Invoices', icon: 'invoices', status: 'available', version: '2.1.2',
    accent: '#2563eb', kicker: 'For trades, services and sole traders',
    highlights: ['Quotes that turn into invoices in one click', 'See who owes you and send reminders', 'GST, VAT or sales tax worked out for you', 'On your Windows PC and your phone'],
    tagline: 'Quotes, invoices and getting paid, on your PC and your phone.',
    blurb: 'Send quotes and invoices, see who owes you, record payments and have your GST, VAT or sales tax worked out. Built for small businesses and sole traders, wherever you are.',
    price: 10, users: 3,
    app: 'invoices', download: 'RiyeserInvoices-Setup.exe',
    shots: [
      ['inv/dashboard.webp', 1600, 1000, 'Riyeser Invoices dashboard: total invoiced, GST collected, outstanding and a monthly chart', 'Your business at a glance', 'Your dashboard: what you’ve invoiced, what’s been paid, who owes you and your tax, at a glance.'],
      ['inv/invoice.webp', 1600, 1000, 'Making a tax invoice, with a live preview of the printed invoice', 'Invoices that look the part', 'Make an invoice with your products and see exactly how it will print, with your tax number and bank details.'],
      ['inv/quotes.webp', 1600, 1000, 'Quotes waiting for the customer, accepted and ready to invoice', 'Win the job, then invoice it', 'Quotes: follow them up, mark them accepted, and turn them into an invoice in one click.'],
      ['inv/tax.webp', 1600, 1000, 'Tax returns: the tax on your sales and purchases for each period (here an Australian BAS)', 'Your tax return, worked out', 'The tax on your sales and purchases for each period, ready to check with your accountant. In Australia it’s laid out like your BAS.'],
    ],
    phone: ['inv/phone-home.webp', 600, 1298, 'Riyeser Invoices on a phone: owed to you, paid this month and what needs you'],
    features: [
      ['quote', 'Quotes that turn into invoices', 'Send a quote, follow it up, and when the customer says yes, make the invoice in one click.'],
      ['invoice', 'Professional tax invoices', 'Your logo, tax number and bank details on every invoice, in your currency. Print, save as PDF or email.'],
      ['paid', 'Get paid faster', 'See who owes you and how late they are, send reminders, and record payments and part payments.'],
      ['gst', 'GST, VAT or sales tax worked out', 'Tax on every line, and a tax return worksheet each period to check with your accountant.'],
      ['repeat', 'Recurring invoices', 'Rent, maintenance contracts and subscriptions: made for you on the day.'],
      ['box', 'Products and stock', 'Your price list, stock counts, suppliers and purchases, if you sell goods.'],
      ['wallet', 'Expenses, cash and bank', 'Fuel, rent, phone, materials: enter them once and they count for your tax and your reports.'],
      ['chart', 'Reports and income tax estimate', 'Profit, sales by client and month, and an estimate of the tax to put aside.'],
      ['phone', 'On your PC and your phone', 'The Windows program works offline; Invoices online on your phone shows the same records.'],
    ],
  },
  {
    // POS (owner, 8 Dec 2026): US$15 a month per terminal, no limit on cashiers. Screenshots from the POS back office
    // redesign (branch feat/2026-12-08-pos-back-office-workflow), sample cafe and water-filter shop.
    id: 'pos', name: 'POS', icon: 'pos', status: 'available',
    accent: '#059669', kicker: 'For shops, cafés and market stalls',
    highlights: ['A fast till anyone can learn in minutes', 'Cash and card, with a Z report that balances', 'Unlimited cashiers, each with their own PIN', 'Keeps selling when the internet drops'],
    tagline: 'The till for shops, cafés and market stalls.',
    blurb: 'Sell at the counter, take cash and card, keep track of stock and see how the day went. Give every staff member their own PIN and only the access they need.',
    price: 15, per: 'terminal', who: 'Unlimited cashiers',
    download: 'RiyeserPOS-Setup.exe',
    shots: [
      ['pos/till.webp', 1600, 1000, 'The Riyeser POS till: products as tiles, the current sale and a Pay button', 'A till anyone can use', 'Tap or scan items, take cash or card, and print or email the receipt.'],
      ['pos/today.webp', 1600, 1000, 'The POS Today page: net sales, average sale, refunds and voids, top products and stock health', 'Know how today is going', 'Today’s sales against last week, your best sellers, low stock and what needs doing, on one page.'],
      ['pos/roles.webp', 1600, 1000, 'Staff roles: Cashier, Supervisor, Stock & products, Kitchen staff, Manager and Read-only, with what each can see and change', 'Staff see only what they need', 'Give each person a role, like Cashier, Supervisor or Manager, or choose exactly what they can see and change. Refunds, voids and big discounts need a manager’s PIN.'],
      ['pos/stock.webp', 1600, 1000, 'Stock levels with low-stock warnings, and Adjust, History and Order on every product', 'Stock that keeps up', 'Every sale takes stock off. See what’s running low, adjust counts, do a stocktake and order from your suppliers.'],
      ['pos/reports.webp', 1600, 1000, 'Reports: sales, trends, products, inventory and purchases for any dates, with the GST summary', 'Reports for any dates', 'Sales, trends, products, stock and purchases for the dates you choose, with a tax summary for your return.'],
    ],
    features: [
      ['till', 'A fast, simple till', 'Tap or scan items, hold sales, split bills, and handle returns and exchanges.'],
      ['card', 'Cash and card', 'Count the float, take cash and card, and close the till with a Z report that balances.'],
      ['users', 'Unlimited cashiers', 'Every staff member gets their own PIN, so each sale shows who made it. Add as many as you need.'],
      ['lock', 'Roles and manager approval', 'Cashier, Supervisor, Manager or your own mix. Voids, refunds and No sale need a manager’s PIN.'],
      ['box', 'Stock and purchase orders', 'Low-stock warnings, stocktakes, transfers between shops, and orders to your suppliers.'],
      ['chart', 'Reports and tax', 'Sales by day, product, cashier and hour, and a tax summary (GST, VAT or sales tax) for your return.'],
      ['kitchen', 'Tables and kitchen screen', 'Open tables and send orders to a screen in the kitchen.'],
      ['repeat', 'Promotions and store credit', 'Run specials and discounts, and give store credit on returns.'],
      ['win', 'Works offline on Windows', 'Keeps selling when the internet drops. Your records stay on your PC.'],
    ],
  },
];

export const available = () => PRODUCTS.filter((p) => p.status === 'available');
export const soon = () => PRODUCTS.filter((p) => p.status === 'soon');
