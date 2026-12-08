# Riyeser Invoices online (riyeser.com/invoices)

The Windows program stays the main copy and works offline. With **Settings → Online access** turned on, it keeps
the business in step with Riyeser online (the Riyeser Link Supabase project), and the web and phone app at
riyeser.com/invoices shows and changes the same records.

## How it works

- Same Riyeser account as Central and Link. The business is a Link workspace; only its members see its invoices
  (checked in the database, not just the app).
- Every change is sent up a few seconds later; changes from elsewhere come down every minute (30 seconds on the phone).
  Offline, changes wait and go when the internet is back.
- Two changes to the same record before syncing: the later one is kept, the other is saved online (`inv_kept`)
  and a "Changed in two places" notice shows in Online access.
- Invoice, quote, receipt and order numbers come from blocks of 20 reserved per device, so the PC and phones
  never give out the same number. (Numbers may skip when a block isn't used up; that's expected.)
- The phone app is a web app: open riyeser.com/invoices, sign in, then Share → Add to Home Screen (iPhone) or
  ⋮ → Install app (Android). It keeps a copy in the browser; signing out removes it.

## Going live (owner steps, not done automatically)

1. **Database:** in the Supabase dashboard for the Riyeser Link project, open SQL Editor and run
   `online/invoices-online.sql` once. It only adds `inv_*` tables and functions; it is safe to run again.
2. **Website:** build with `npm run build -- --cloud` (CI does this too) and publish the contents of
   `web/dist-cloud/` as `website/invoices/` on the website branch, so it is served at https://riyeser.com/invoices/.
3. **Supabase auth URLs:** add `https://riyeser.com/invoices/` to Authentication → URL Configuration → Redirect URLs
   (for password-reset links later).
4. Install Riyeser Invoices 2.1.0 on the office PC, then Settings → Online access → sign in → pick the business.

## Tests

`online/test` runs the SQL and both sides against PostgreSQL with a stand-in for Supabase's sign-in:

```
PG_TEST="-h /tmp/pg -p 5499 -U postgres" node --test online/test/sql.test.mjs online/test/sync.test.mjs online/test/web.test.mjs
```

`demo-standin.mjs` fills a stand-in from a PC data folder for trying the web app locally.
