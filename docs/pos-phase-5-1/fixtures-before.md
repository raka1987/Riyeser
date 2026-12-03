# Calculation fixtures: Riyeser POS 2.12.0 (before Phase 5.1)

Run on origin/main `5a42fc48` (POS 2.12.0) with `pytest tests/test_pos_p51_fixtures.py`, through the real till, refund,
transfer and stocktake routes. Test company: a synthetic New Zealand shop made with the program's own NZ country preset
(`riyeser/countries.json`: GST 15%, NZD). No tax rule was written for the test. Widget: $100.00 ex GST, cost $60.00,
120 bought in.

Result on 2.12.0: **5 passed, 2 failed**.

| # | Fixture | Expected (handoff) | 2.12.0 actual | Result |
|---|---------|--------------------|---------------|--------|
| F1 | 2 x $100 ex tax, 10% discount, 15% tax | net $180.00, tax $27.00, payable $207.00, COGS $120.00, profit $60.00 | net $180.00, tax $27.00, payable $207.00, COGS $120.00, profit $60.00 | Pass |
| F2 | Return one identical unit | net $90.00, tax $13.50, COGS $60.00, profit $30.00 (report net ex tax $90.00) | net $90.00, tax $13.50, COGS $60.00, profit $30.00, report $90.00 | Pass |
| F3 | Tax-inclusive $115 at 15% | $100.00 net, $15.00 tax | $100.00 net, $15.00 tax (`split_inclusive` and a real till sale) | Pass |
| F4 | $207 split $100 cash / $107 card | one sale, $207 collected | 1 sale, 2 tenders, $207.00 collected, gross $207.00 | Pass |
| F5 | 10% limit, 6% on the line then 6% on the basket | 11.64% effective, approval required (sale refused without it) | No basket discount exists: the extra 6% was ignored, the sale went through at 6% ($108.10) with no approval | **Fail** |
| F6 | Transfer 40 from source 100 to destination 20, receive 38 | source 60, transit 2, destination 58, total 120 | source 60, transit 2, destination 58, total 120, status Part received | Pass |
| F7 | Stocktake expected 120, count 118, then a sale of 3 | adjusted 115, variance -2 | adjusted 118, variance +1 (the count was compared with the 117 on hand when Save was pressed) | **Fail** |

Notes

* Money is stored as integer cents. Line maths multiplies in binary floating point and rounds half-up to the cent with
  `Decimal` (`riyeser/db.py round_cents`). No fixture showed a rounding difference.
* F5 also checked: on 2.12.0 an approval is not tied to the cart. A probe obtained a supervisor's approval for a 15%
  discount and used it on a different 4-item cart at 12% (accepted). See README "Open questions".
* After Phase 5.1: see `fixtures-after.md`.
