# Riyeser Windows programs (this branch: `main`)

The website, Riyeser HQ and riyeser.com/link live on `module/desk-assistant`; its CLAUDE.md covers them.

## What ships
- Two Windows programs are built from this code: **Riyeser Invoices** and **Riyeser POS**
  (`python packaging/build_desktop.py --edition invoices|pos`, `.github/workflows/desktop.yml`). The edition is baked
  into the build (`riyeser/_built_edition.py`); `riyeser/edition.py` reads it (`RIYESER_APP_EDITION` overrides it).
- Each program signs in to riyeser.com by itself (`riyeser/account.py`, `riyeser/riyeser_session.py`). Riyeser
  Central is not used any more (owner, 9 Dec 2026): no Central sign-in hand-off, no local API for Central.
- Riyeser Estimate, Riyeser Bookings (and Bookings inside the other programs), the Online orders pages that went
  through Central, POS branches through Central, and the relay for Riyeser Link Office (`relay/`) were deleted
  (9 Dec 2026). Don't bring them back without the owner asking.
- In the POS back office, nothing opens the till except **Open POS**.

## Rules
- Never change prices, billing, PayPal, licences or seat rules (`riyeser/licence.py`, `signed_licence.py`,
  `trial_guard.py`, `plan.py`, `account.py`, `PRICE_USD`/`PRICES` in `riyeser/db.py`, the role presets in
  `perms.py`) unless the owner asks for that change.
- Keep the behaviour of the two shipped programs unchanged unless the task is about them.

## Left on purpose (not dead code)
- The Accounting screens (banking, expenses, payroll, journals, reports, links): run from source with no edition
  baked in, the program shows them, and the test suite runs that way. They share the ledger and documents code with
  Invoices. Removing them is a separate job.
- `riyeser/measure/` (store, geometry, units, drawing, floorplan, photos): quotes made by Riyeser Estimate still print
  with their measurement pages in Invoices, and its tables stay in company files.
- The bookings tables and migrations in `riyeser/db.py` / `schema.sql`: old company files have them.
- `riyeser/demo_mode.py` (read by `licence.py`), `shop_link.py` / `multishop.py` / `shop_sync.py` (they talk to
  Riyeser online directly), `supabase/functions/` (used by the website and the programs' sign-in and licences).

## Tests
- `python -m pytest -q` (about 10 minutes). Browser checks in `tests/browser/` (Playwright, run by hand).
