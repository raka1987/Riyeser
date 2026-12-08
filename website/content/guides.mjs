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
const PT = usd(COLLECTION_PRICE.pro);             // Pro Tools, founding price
const USERS = PRICE.users_included;
const EXTRA = usd(PRICE.extra_user);

export const GUIDES = [
  {
    id: 'job-management-software-tradies',
    title: 'Job Management Software for Tradies in Australia',
    h1: 'Job management software for tradies',
    eyebrow: 'Guide · Trades · Bookings',
    description: 'Book jobs and site visits, give them to your team, get the customer\'s signature on site, then invoice in one click. Windows software for tradies, 90 days free.',
    lead: 'Riyeser Bookings is job management software for Australian tradies on a Windows PC: book jobs at the customer\'s address, give each visit to someone on your team, tick off the checklist, take before and after photos and get the customer\'s signature on a phone or tablet, then invoice the job in one click. It works offline and is free for 90 days, with no card.',
    progs: ['bookings', 'estimate', 'invoices', 'accounting'],
    shot: ['bookings', 'Riyeser Bookings', 'shots/bookings-day.webp', 'Riyeser Bookings day view: a column for each staff member, travel time before call-outs, hours they don\'t work shaded, and an Unassigned column for requests', 1440, 900],
    updated: '2026-12-08',
    body: (up) => `
<p>If you're a plumber, electrician, builder, landscaper or any other trade business, the work between the phone call and getting paid
is where time goes missing: who's going where, what was done on site, whether the customer agreed it was finished, and which jobs still
haven't been invoiced. Riyeser Bookings keeps all of that in one place on your own Windows PC. It comes with the Business Suite plan and is
<b>free for 90 days, with no card</b>.</p>

<h2>What job management software for a trade business needs to do</h2>
<p>Whatever you use, running jobs comes down to the same few things. Here is how Riyeser Bookings covers each one:</p>
<ul class="ticks">
  <li><b>Book the job:</b> the customer, the job address and the job type, with the time it takes filled in by itself.</li>
  <li><b>Give it to the right person:</b> a day view with a column for each tradie, travel time before call-outs, and an Unassigned column for requests nobody has yet.</li>
  <li><b>No double-booking:</b> Bookings warns you before you book someone who's already busy. Tick <b>Allow double-booking</b> only if you mean it.</li>
  <li><b>Jobs with several visits:</b> time and parts for each visit, at a fixed price or time and materials.</li>
  <li><b>On site:</b> big Start and Finish buttons record the time on site, a checklist for each job type, and before and after photos from the phone or tablet camera.</li>
  <li><b>Sign-off:</b> the customer signs on screen and the job sheet locks, with a job sheet PDF to download or email.</li>
  <li><b>Get paid:</b> <b>Invoice this job</b> makes the invoice, and one list shows finished jobs still waiting for an invoice.</li>
</ul>

<h2>From the phone call to the invoice</h2>
<ol>
  <li><b>Set up once.</b> In <b>Setup → Bookings setup</b>, choose <b>Trades &amp; site jobs</b>, add your team, and add your job types with how long they take, their price, their labour rate and an on-site checklist (for example "Turn off the water" and "Test for leaks").</li>
  <li><b>Book it.</b> Click <b>+ New</b>, choose the service and a day, then a free time for each person. <b>Anyone free</b> gives it to whoever has the fewest bookings that day, and says who and why. Drag a booking on the calendar to move it.</li>
  <li><b>Do the work.</b> On site, open <b>On site</b> on the phone or tablet, tap today's visit and press <b>▶ Start work</b>. Tick the checklist as you go (each tick is saved with the time) and add photos marked Before or After.</li>
  <li><b>Finish.</b> Choose <b>Work finished</b>, <b>Return visit needed</b> or <b>Couldn't get in</b>, and press <b>■ Finish work</b>. The time on site is logged as labour. Forgot to press Start? You can type the times.</li>
  <li><b>Sign off.</b> Go through the job sheet with the customer. They sign with a finger and type their name, and you press <b>✔ Sign and lock the job sheet</b>. A signed job sheet can't change; a manager can unlock it with a reason, and who, when and why are kept.</li>
  <li><b>Invoice.</b> Click <b>Invoice this job</b>. For time-and-materials jobs it charges the time on site at the job type's labour rate (or the staff member's rate, or your hourly rate), plus the parts used. Fixed-price jobs charge the agreed price. The invoice includes GST and is in Riyeser Accounting and Invoices straight away.</li>
</ol>

<h2>Quotes that become jobs</h2>
<p>If you quote first, an accepted quote in <a href="${up}programs/invoices.html">Riyeser Invoices</a> or Accounting becomes a job with
<b>Make a booking job</b>: the customer, address and the quote's lines and price come across, ready to book a time. Invoicing it uses the
quote's lines, so nothing is charged twice. To measure the job first, <a href="${up}programs/estimate.html">Riyeser Estimate</a> measures on a
plan, a photo or the map and turns it into a quote with trade templates. Map sizes come from satellite imagery, so check them on site.</p>

<h2>Your customers and your day</h2>
<p><b>Today</b> is the home screen: today's bookings, unpaid invoices and the customers you said you'd call back. Each customer has a page with
every booking, quote, invoice and payment in one list, with notes and call-back reminders. Customers who often cancel or don't show are
flagged. Bookings opens the same company file as Accounting, Invoices and POS, so customers are shared and you don't type them in twice.
Reminder emails go out the day before, through your own email settings.</p>
<p>Customers can also book online (beta): a booking form on your website, or your own booking page on riyeser.com. Bookings arrive on your
PC for you to confirm. This needs the internet, a Riyeser account and Riyeser Central running on one PC.</p>

<h2>What to know before you start</h2>
<ul class="ticks no">
  <li><b>Windows only.</b> Bookings runs on Windows 10 and 11 PCs. There is no Mac version.</li>
  <li><b>On site needs the same network.</b> The On site page, photos and the customer's signature work on a phone or tablet on the same network as the PC running Bookings. Check that suits the way your crew works before you rely on it.</li>
  <li><b>Not yet:</b> text message reminders, recurring bookings, cancellation fees and sync with Google, Outlook or iCal calendars.</li>
  <li><b>Online bookings are beta</b> and need the internet. Everything else works offline, and your records stay on your PC.</li>
  <li><b>GST and your BAS:</b> Bookings uses your company file's tax settings. Have your accountant or BAS agent check your setup before you rely on it for tax.</li>
</ul>

<h2>What it costs</h2>
<p>Riyeser Bookings comes with <b>Business Suite</b>: ${BS} a month per business at the founding price (the first ${FOUNDING.places}
businesses that pay, for their first ${FOUNDING.months} months), then ${BS_LIST}. That also includes Accounting Plus (so you have proper books
for the invoices Bookings makes), Riyeser Link Chat, Payroll and POS. ${USERS} users are included, then ${EXTRA} a month for each extra user.
Riyeser Invoices and Estimate are in the other plan, <b>Pro Tools</b> (${PT} a month at the founding price). Each plan has its own 90-day
free trial, and you can try both at once. Prices are in US dollars. See <a href="${up}pricing.html">Pricing</a>.</p>
<p>Try it first: download <a href="${up}downloads.html">Riyeser Central</a>, add Bookings and choose <b>Trades &amp; site jobs</b>. The
<a href="${up}help/bookings.html">Bookings guide</a> walks you through your first job, and <a href="${up}industries/trades.html">Trades &amp;
construction</a> shows the other programs tradies use.</p>`,
    faq: [
      ['Can my team see their jobs and sign off on a phone?', 'Yes, on a phone or tablet on the same network as the PC running Bookings. They open On site, tap the visit, press Start work, tick the checklist, add photos and get the customer to sign. Bookings itself runs on a Windows PC.'],
      ['Can I invoice a job straight from Bookings?', 'Yes. Click Invoice this job. Time-and-materials jobs charge the time on site at your labour rate plus the parts used; fixed-price jobs charge the agreed price. The invoice includes GST and appears in Riyeser Accounting and Invoices.'],
      ['Can a job have more than one visit?', 'Yes. Trades jobs can have several visits, each with its own time on site, parts, checklist, photos and notes. The job sheet PDF shows every visit.'],
      ['Does it send SMS reminders?', 'Not yet. Reminders go by email the day before, through your own email settings. Text message reminders, recurring bookings and calendar sync with Google or Outlook are not supported.'],
      ['Does it work without the internet?', 'Yes. Bookings works offline and keeps your records on your PC. Online bookings from your website or booking page, and emailing job sheets, need the internet.'],
      ['Can I try it before paying?', 'Yes. Bookings is free for 90 days with the rest of Business Suite, with no card. Download Riyeser Central from the Downloads page and add Bookings.'],
    ],
  },
  {
    id: 'payroll-software-australia',
    title: 'Payroll Software for Small Business in Australia',
    h1: 'Payroll software for Australian small businesses',
    eyebrow: 'Guide · Payroll · Beta',
    description: 'Windows payroll for Australian small businesses: PAYG withholding from the ATO formulas, super, rosters, a PIN time clock and payslips. In beta, 90 days free.',
    lead: 'Riyeser Payroll works out PAYG withholding from the ATO\'s own formulas and super under the Payday Super rules, on your Windows PC. Roster your staff, let them clock in with a PIN, preview the pay run, then print, email or save every payslip. Australian payroll is in beta, and it doesn\'t do Single Touch Payroll reporting yet.',
    progs: ['payroll', 'accounting', 'pos'],
    shot: ['payroll', 'Riyeser Payroll', 'shots/payroll-run.webp', 'A finished pay run in Riyeser Payroll: hours, gross pay, tax, super and net pay for each person, with payslip buttons', 1440, 630],
    updated: '2026-12-03',
    body: (up) => `
<p>If you run a café, a shop, a trade business or a small office in Australia, pay day means working out each person's hours, the
tax to withhold, their super and their payslip. Riyeser Payroll does that on your own Windows PC and keeps the records there. It comes
with the Business Suite plan and is <b>free for 90 days, with no card</b>. Australian payroll is new, so it is marked <b>beta</b>: compare
your first few pay runs with the ATO's calculator before you rely on it.</p>

<h2>What it works out for Australia</h2>
<ul class="ticks">
  <li><b>PAYG withholding</b> from the ATO's Schedule 1 formulas (payments from 1 July 2026), from each person's TFN declaration: tax-free threshold or not, Australian or foreign resident, and a half or full Medicare levy exemption.</li>
  <li><b>Study and training loans</b> (HELP, VSL, SSL, AASL) from the ATO's Schedule 8.</li>
  <li><b>No TFN:</b> 47% is withheld, as the ATO requires, until you add it. Tick "Applied for a TFN" for up to 28 days while they wait.</li>
  <li><b>Super</b> at 12% on qualifying earnings: ordinary hours, leave taken, allowances and bonuses, but not overtime or unused leave paid out when someone finishes. It stops at the ATO's maximum contributions base for the year ($270,830 in 2026–27).</li>
  <li><b>Weekly, fortnightly or monthly pay</b>, using the ATO's rules for each. Paying twice a month works too, with a note to check it, because the ATO has no method for it.</li>
  <li><b>Set up for Australia</b>: your currency, your state's time zone, a financial year from 1 July, and starting leave of 4 weeks' annual and 10 days' personal leave for you to check against your award.</li>
</ul>

<h2>How a pay run works</h2>
<ol>
  <li>Plan the week's <b>roster</b> and publish it: staff see their shifts on the time clock, on a printed copy, or as a WhatsApp / SMS text.</li>
  <li>Staff <b>clock in and out</b> with a 4-digit PIN on a shared PC. Hours land in Timesheets, with early and late starts shown against the roster.</li>
  <li>Open <b>Payroll</b> and click <b>Preview</b>: hours, gross pay, PAYG, super, other deductions and net pay for each person.</li>
  <li>Click <b>Finalise pay run</b>, then print, email or save the payslips as PDFs, with year-to-date totals.</li>
</ol>
<p>Overtime and public holiday rates come from rules you set to your award or agreement, and nobody's pay changes until you tick
"I've checked these rules". With <a href="${up}programs/accounting.html">Riyeser Accounting Plus</a>, finished pay runs come into your
books.</p>

<h2>What to know before you start</h2>
<ul class="ticks no">
  <li><b>No Single Touch Payroll yet.</b> Australian employers must report each pay to the ATO through Single Touch Payroll, and Riyeser Payroll doesn't do that. Keep reporting the way you do now, or ask your accountant or BAS agent how to report.</li>
  <li><b>Payday Super:</b> since 1 July 2026, super is paid to each person's fund with every pay. Riyeser works out how much; you pay it to the funds.</li>
  <li><b>Not done the ATO's way yet:</b> bonuses (Schedule 5), unused leave paid out on finishing (Schedule 7) and tax offsets claimed on a withholding declaration. The pay run shows a note when one of these comes up, so you can check it.</li>
  <li><b>Beta:</b> compare your first pay runs with the <a href="https://www.ato.gov.au/calculators-and-tools/tax-withheld-calculator" target="_blank" rel="noopener">ATO's Tax withheld calculator</a>, and tell us at <a href="mailto:info@riyeser.com">info@riyeser.com</a> if anything differs.</li>
  <li><b>Windows only:</b> Windows 10 and 11 PCs. Emailing payslips needs the internet and your own email settings; everything else works offline.</li>
  <li><b>Not the payroll inside Accounting Plus,</b> which is an estimate only. For real pay runs, use Riyeser Payroll.</li>
</ul>

<h2>What it costs</h2>
<p>Riyeser Payroll comes with <b>Business Suite</b>: ${BS} a month per business at the founding price (the first ${FOUNDING.places}
businesses that pay, for their first ${FOUNDING.months} months), then ${BS_LIST}. That also includes Accounting Plus, Bookings, Riyeser Link
Chat and POS. ${USERS} users are included, then ${EXTRA} a month for each extra user. Payroll has <b>unlimited employees</b>, and staff who
only clock in or see their payslips are free. Prices are in US dollars. See <a href="${up}pricing.html">Pricing</a>.</p>
<p>Try it first: download <a href="${up}downloads.html">Riyeser Central</a>, add Payroll and choose Australia when it asks. The
<a href="${up}help/payroll.html">Payroll guide</a> walks you through your first pay run. In Fiji? See
<a href="${up}guides/payroll-software-fiji.html">Payroll software for Fiji</a>.</p>`,
    faq: [
      ['Does Riyeser Payroll work out PAYG withholding?', 'Yes, in beta. It uses the ATO\'s Schedule 1 formulas for payments from 1 July 2026, from each person\'s TFN declaration (tax-free threshold, residency and Medicare levy exemption), and Schedule 8 for study and training loans. Without a TFN it withholds 47%.'],
      ['Does it work out super?', 'Yes. It works out the 12% super guarantee on qualifying earnings (not overtime or unused leave paid out on finishing), up to the maximum contributions base of $270,830 for 2026–27. You pay the super to each person\'s fund with every pay.'],
      ['Does it do Single Touch Payroll?', 'Not yet. You still need to report each pay to the ATO through Single Touch Payroll another way. Ask your accountant or BAS agent.'],
      ['Can I print or email payslips?', 'Yes. Payslips show year-to-date totals. Print them, save them as PDFs, or email them once your email settings are filled in. Staff can see and print their own.'],
      ['How many employees can I pay?', `Unlimited employees. Business Suite includes ${USERS} users, then ${EXTRA} a month per extra user, and staff who only clock in or see their payslips are free.`],
      ['Can I try it before paying?', 'Yes. Payroll is free for 90 days, with no card. Download Riyeser Central from the Downloads page and add Payroll.'],
    ],
  },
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
  <li><b>Also for Australia and New Zealand,</b> in beta, but without Single Touch Payroll reporting to the ATO or payday filing to Inland Revenue. See <a href="${up}guides/payroll-software-australia.html">Payroll software for Australia</a>.</li>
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
      ['Is it for Australia or New Zealand too?', 'Yes, in beta. Payroll 2.8 works out PAYG and super for Australia, and PAYE and KiwiSaver for New Zealand. It doesn\'t do Single Touch Payroll reporting to the ATO or payday filing to Inland Revenue yet. Rates are pre-filled starting points: check them with your accountant or the tax office.'],
      ['How many employees can I pay?', `Unlimited employees. Business Suite includes ${USERS} users, then ${EXTRA} a month per extra user, and staff who only clock in or see their payslips are free.`],
      ['Can I bring in my old Excel wage sheets?', 'Yes. Import wage reports takes Excel workbooks with one sheet per person and a row per week, several months at once, and nothing is saved until you click Import.'],
      ['Can I try it before paying?', 'Yes. Payroll is free for 90 days, with no card. Download Riyeser Central from the Downloads page and add Payroll.'],
    ],
  },
];
