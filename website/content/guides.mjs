// Guides: plain-English pages for things small businesses search for ("payroll software for Fiji"), each answering the
// question in its first paragraph, saying honestly what Riyeser does and doesn't do, and linking to the program pages,
// pricing and the 90-day free trial. Built by build.mjs into /guides/<id>.html, listed on /guides/ and in the sitemap.
//
// Every fact here must come from the site's own content (build.mjs, content/features.mjs, help.mjs) or CLAUDE.md.
// Prices come from prices.mjs, never typed in. Tax and payroll rates: send readers to their accountant or the tax office.
//
// A guide: id (its address), title (the search result title, 30-60 characters), h1, description (70-160 characters),
// lead (the answer, shown under the h1), progs (program ids it links from), updated (YYYY-MM-DD),
// body(up) (HTML sections), faq ([question, answer] pairs, plain text: shown on the page and as FAQ structured data).
import { PRICE, FOUNDING, COLLECTION_PRICE, COLLECTION_LIST, usd } from '../prices.mjs';

const BS = usd(COLLECTION_PRICE.business);        // Business Suite, founding price
const BS_LIST = usd(COLLECTION_LIST.business);    // Business Suite, after the founding price
const USERS = PRICE.users_included;
const EXTRA = usd(PRICE.extra_user);

export const GUIDES = [
  {
    id: 'payroll-software-fiji',
    title: 'Payroll Software for Fiji: PAYE, FNPF and Payslips',
    h1: 'Payroll software for Fiji',
    eyebrow: 'Guide · Payroll',
    description: 'Run Fiji pay runs on a Windows PC: rosters, a PIN time clock, PAYE and FNPF from the rates you enter, and payslips as PDFs. Free for 90 days.',
    lead: 'Riyeser Payroll is Windows payroll software for Australia, New Zealand and Fiji, and for Fiji it works out PAYE and FNPF. Plan the roster, let staff clock in with a PIN, then run pay weekly, fortnightly, twice a month or monthly, with PAYE and FNPF worked out from the rates you enter and payslips for everyone.',
    progs: ['payroll', 'accounting', 'pos'],
    shot: ['payroll', 'Riyeser Payroll', 'shots/payroll-run.webp', 'A finished pay run in Riyeser Payroll: hours, gross pay, FNPF, PAYE and net pay for each person, with payslip buttons', 1440, 630],
    updated: '2026-12-03',
    body: (up) => `
<p>If you run a shop, a restaurant, a building crew or an office in Fiji, payroll is usually the job that eats the most time each week:
adding up hours, working out PAYE and FNPF for each person, writing payslips and keeping the records. Riyeser Payroll does that work on
your own Windows PC, keeps your records there, and works without the internet. It comes with the Business Suite plan and is
<b>free for 90 days, with no card</b>.</p>

<h2>What payroll software for a Fiji business needs to do</h2>
<p>Whatever program you use, a Fiji pay run has the same parts. Riyeser Payroll covers each of them:</p>
<ul class="ticks">
  <li><b>Hours:</b> a weekly roster, a time clock with a 4-digit PIN, and timesheets that flow straight into the pay run.</li>
  <li><b>PAYE and FNPF:</b> worked out from the rates in your pay rules, with the FNPF employee and employer percentages, unpaid break rules and regular deductions.</li>
  <li><b>Pay runs:</b> weekly, fortnightly, twice a month or monthly, for unlimited employees. Preview first, then finalise.</li>
  <li><b>Payslips:</b> with year-to-date totals, printed, emailed or saved as PDFs.</li>
  <li><b>Leave:</b> annual and sick leave taken and left for each person.</li>
  <li><b>Records:</b> pay history, an audit trail, login history and a backup every day (the last 30 kept).</li>
</ul>

<h2>How a pay run works</h2>
<ol>
  <li>Open <b>Payroll</b>. Under <b>New pay run</b>, check the dates and click <b>Preview</b>.</li>
  <li>You see hours, gross pay, FNPF, PAYE, other deductions and net pay for each person.</li>
  <li>Fix anything that looks wrong in <b>Timesheets</b> (shifts still clocked in, or over 12 hours, are flagged), then preview again.</li>
  <li>Click <b>Finalise pay run</b>, then <b>Print all payslips</b> or <b>Export payslips</b> to save them as PDFs: one for each person, or all in one.</li>
</ol>
<p>For staff who don't clock in, choose <b>Fill from the roster</b>: hours come from the published roster, less unpaid breaks. Each pay run
then shows rostered hours, paid hours and the difference for hourly staff, so you can see overtime or short shifts at a glance.</p>

<h2>Rosters and the time clock</h2>
<p>Plan the week with a row for each person and a column for each day. Copy last week, add open shifts nobody has yet, and drag a shift to
move it. The roster warns you about overlapping shifts, leave already booked, shifts over 12 hours and long weeks, and shows hours and
estimated wages for the week. Press <b>Publish the roster</b> and staff see their shifts on the time clock, on a printed copy for the wall,
or as a WhatsApp / SMS text you paste into a message. That suits <a href="${up}industries/hospitality.html">restaurants and cafes</a>,
<a href="${up}industries/retail.html">shops</a> and <a href="${up}industries/hotels.html">hotels and resorts</a> with changing shifts.</p>
<p>On a shared PC, staff tap their name and type their PIN to clock in or out. Timesheets then show who started or finished early or late
against the roster.</p>

<h2>Payslips, access and records</h2>
<p>Everyone can open <b>My payslips</b> to see and print their own payslips. You choose what each person can see: Owner, Payroll officer,
Supervisor (their own team, without pay rates or bank details), Employee self-service or Read-only. Staff, pay rates, bank details,
timesheets and payslips are kept on the PC that runs Payroll, not online. Copy the daily backups to a USB stick or cloud drive now and then,
in case that computer is lost or breaks.</p>

<h2>Moving from Excel wage sheets</h2>
<p>Many Fiji businesses keep wages in a monthly Excel workbook. <b>Import wage reports</b> brings those in: one sheet per person, a row per
week, several months at once. You match each sheet to a staff member, and nothing is saved until you click <b>Import</b>. You can also open
your bank statement (PDF, CSV or Excel), click <b>Find wage payments</b>, and the payments show next to each person's pay history.</p>

<h2>Into your books</h2>
<p>With <a href="${up}programs/accounting.html">Riyeser Accounting Plus</a> (also in Business Suite), finished pay runs appear under
<b>Banking → Import from Riyeser Payroll</b>, recording the wages, tax and employer contributions in your books, with rostered and paid
hours side by side. Your last pay run also shows on your Riyeser Central home screen.</p>

<h2>What to know before you start</h2>
<ul class="ticks no">
  <li><b>You enter and check the rates.</b> FNPF percentages are in <b>Payroll → Payroll rules</b> and the PAYE brackets in <b>Settings &amp; access → Payroll</b>: you enter them. Check them against the current FRCS and FNPF rules, or with your accountant, before you pay staff. Riyeser's tax and payroll settings have not been independently checked.</li>
  <li><b>Windows only.</b> Payroll runs on Windows 10 and 11 PCs. There is no Mac version.</li>
  <li><b>Also for Australia and New Zealand,</b> but without Single Touch Payroll reporting to the ATO or payday filing to Inland Revenue.</li>
  <li><b>Not the payroll inside Accounting Plus.</b> That one is an Australian estimate only and not for real pay runs yet. For real pay runs, use Riyeser Payroll.</li>
  <li><b>Emailing payslips needs the internet</b> and your own email settings. Everything else works offline.</li>
</ul>

<h2>What it costs</h2>
<p>Riyeser Payroll comes with <b>Business Suite</b>: ${BS} a month per business at the founding price (the first ${FOUNDING.places}
businesses that pay, for their first ${FOUNDING.months} months), then ${BS_LIST}. That also includes Accounting Plus, Bookings, Riyeser Link
Chat and POS. ${USERS} users are included, then ${EXTRA} a month for each extra user. Payroll has <b>unlimited employees</b>, and staff who
only clock in or see their payslips are free. All prices are in US dollars. See <a href="${up}pricing.html">Pricing</a> for the details.</p>
<p>Try it first: download <a href="${up}downloads.html">Riyeser Central</a>, add Payroll, and you have 90 days free, with no card. The
<a href="${up}help/payroll.html">Payroll guide</a> walks you through your first pay run, and <a href="${up}countries.html">Countries</a> shows
what is filled in for Fiji.</p>`,
    faq: [
      ['Does Riyeser Payroll work out PAYE and FNPF for Fiji?', 'Yes. Each pay run shows gross pay, FNPF, PAYE, other deductions and net pay for each person, worked out from the PAYE brackets and FNPF percentages you enter in your pay rules. Check those rates against the current FRCS and FNPF rules, or with your accountant, before you pay staff.'],
      ['Can I print or email payslips?', 'Yes. Payslips show year-to-date totals. Print them, save them as PDFs (one per person or all in one), or email them once your email settings are filled in. Staff can also see and print their own payslips.'],
      ['Does it work without the internet?', 'Yes. Payroll works offline and keeps your records on your own PC. Only emailing payslips needs the internet.'],
      ['Is it for Australia or New Zealand too?', 'Yes. Payroll 2.8 works out PAYG and super for Australia, and PAYE and KiwiSaver for New Zealand. It doesn\'t do Single Touch Payroll reporting to the ATO or payday filing to Inland Revenue yet. Rates are pre-filled starting points: check them with your accountant or the tax office.'],
      ['How many employees can I pay?', `Unlimited employees. Business Suite includes ${USERS} users, then ${EXTRA} a month per extra user, and staff who only clock in or see their payslips are free.`],
      ['Can I bring in my old Excel wage sheets?', 'Yes. Import wage reports takes Excel workbooks with one sheet per person and a row per week, several months at once, and nothing is saved until you click Import.'],
      ['Can I try it before paying?', 'Yes. Payroll is free for 90 days, with no card. Download Riyeser Central from the Downloads page and add Payroll.'],
    ],
  },
];
