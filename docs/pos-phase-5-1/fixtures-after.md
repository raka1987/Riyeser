# Calculation fixtures: Riyeser POS 2.13.0 (after Phase 5.1 P0)

The same fixtures as `fixtures-before.md`, run on branch `feat/pos-phase-5-1` with
`pytest tests/test_pos_p51_fixtures.py` through the real till, refund, transfer and stocktake routes, in the same
synthetic New Zealand company (the program's own NZ preset: GST 15%, NZD, time zone Pacific/Auckland). No tax rule was
written for the test.

Result on 2.13.0: **7 passed, 0 failed** (2.12.0: 5 passed, 2 failed).

| # | Fixture | Expected (handoff) | 2.13.0 actual | Result |
|---|---------|--------------------|---------------|--------|
| F1 | 2 x $100 ex tax, 10% discount, 15% tax | net $180.00, tax $27.00, payable $207.00, COGS $120.00, profit $60.00 | net $180.00, tax $27.00, payable $207.00, COGS $120.00, profit $60.00 | Pass |
| F2 | Return one identical unit | net $90.00, tax $13.50, COGS $60.00, profit $30.00 (report net ex tax $90.00) | net $90.00, tax $13.50, COGS $60.00 (at the cost kept on the sale line), profit $30.00, report $90.00 on the business's own date | Pass |
| F3 | Tax-inclusive $115 at 15% | $100.00 net, $15.00 tax | $100.00 net, $15.00 tax | Pass |
| F4 | $207 split $100 cash / $107 card | one sale, $207 collected | 1 sale, 2 tenders, $207.00 collected, gross $207.00 | Pass |
| F5 | 10% limit, 6% on the line then 6% on the basket | 11.64% effective, approval required | Refused without approval ("Discount of 11.64%, over the 10% limit (Everyone)"); nothing sold. With a manager's PIN for that exact cart it sells at $101.61 inc GST ($13.39 off $115.00 = 11.64%) | **Pass** (was Fail) |
| F6 | Transfer 40 from source 100 to destination 20, receive 38 | source 60, transit 2, destination 58, total 120 | source 60, transit 2, destination 58, total 120, status Part received (the 2 stay in transit until reconciled) | Pass |
| F7 | Stocktake expected 120, count 118, then a sale of 3 | adjusted 115, variance -2 | adjusted 115, variance -2 (the count is compared with the 120 there when counting started) | **Pass** (was Fail) |

Notes

* F5's approved price: $115.00 less 6% = $108.10, less 6% of that ($6.49, the basket discount, in whole cents) =
  $101.61. `test_pos_p51_discounts.py` checks this, the approval's one-time use and its audit record, and that the books
  balance.
* The new behaviour behind each fixture is also covered by its own tests: `test_pos_p51_calc.py` (a),
  `test_pos_p51_discounts.py` (b), `test_pos_p51_negative.py` (negative stock), `test_pos_p51_transfers.py` (c),
  `test_pos_p51_stocktake.py` (d), `test_pos_p51_mode.py` (e), `test_pos_p51_upgrade.py` (f).
