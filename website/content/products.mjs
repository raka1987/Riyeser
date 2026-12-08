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
export const PRODUCTS = [
  {
    id: 'invoices', name: 'Invoices', icon: 'invoices', status: 'available', version: '2.1.2',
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
    id: 'pos', name: 'POS', icon: 'pos', status: 'soon',
    tagline: 'The till for shops, cafés and market stalls.',
    blurb: 'We’re rebuilding Riyeser POS from the ground up, to work hand in hand with Invoices.',
  },
];

export const available = () => PRODUCTS.filter((p) => p.status === 'available');
export const soon = () => PRODUCTS.filter((p) => p.status === 'soon');
